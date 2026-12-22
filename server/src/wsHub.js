import { WebSocketServer } from 'ws';
import { URL } from 'node:url';

export class WsHub {
  constructor({ server, repo, bus }) {
    this.repo = repo;
    this.bus = bus;
    this.matchClients = new Map(); // matchId -> Set<ClientState>
    this.matchUnsubs = new Map(); // matchId -> unsubscribe fn
    this.wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });

    this.handleUpgrade = this.handleUpgrade.bind(this);
    server.on('upgrade', this.handleUpgrade);

    this.heartbeat = setInterval(() => {
      for (const clients of this.matchClients.values()) {
        for (const client of clients) {
          if (!client.isAlive) {
            try {
              client.ws.terminate();
            } catch {}
            continue;
          }
          client.isAlive = false;
          try {
            client.ws.ping();
          } catch {}
        }
      }
    }, 25_000);
    this.heartbeat.unref?.();
  }

  handleUpgrade(req, socket, head) {
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      socket.destroy();
      return;
    }

    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    const matchId = (url.searchParams.get('matchId') || 'demo').trim();
    const match = this.repo.getMatch(matchId);
    if (!match) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const sinceRaw = url.searchParams.get('since');
    const parsedSince = sinceRaw !== null ? Number.parseInt(sinceRaw, 10) : 0;
    const since = Number.isFinite(parsedSince) && parsedSince >= 0 ? parsedSince : 0;

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.onConnection(ws, matchId, since);
    });
  }

  ensureBusSubscription(matchId) {
    if (this.matchUnsubs.has(matchId)) return;
    const unsub = this.bus.subscribe(matchId, (event) => {
      this.broadcast(matchId, event);
    });
    this.matchUnsubs.set(matchId, unsub);
  }

  cleanupMatchIfEmpty(matchId) {
    const clients = this.matchClients.get(matchId);
    if (clients && clients.size > 0) return;
    this.matchClients.delete(matchId);
    const unsub = this.matchUnsubs.get(matchId);
    if (unsub) {
      unsub();
      this.matchUnsubs.delete(matchId);
    }
  }

  sendRaw(ws, payload) {
    if (ws.readyState === 1) {
      try {
        ws.send(payload);
      } catch {}
    }
  }

  onConnection(ws, matchId, since) {
    const client = {
      ws,
      matchId,
      isAlive: true,
      replaying: true,
      lastSentSeq: since,
      buffer: [],
    };

    if (!this.matchClients.has(matchId)) {
      this.matchClients.set(matchId, new Set());
    }
    // Subscribe BEFORE querying SQLite so no ball emitted mid-replay can ever slip through
    this.ensureBusSubscription(matchId);
    this.matchClients.get(matchId).add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === 'ping') {
          this.sendRaw(ws, JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {}
    });

    const removeClient = () => {
      const set = this.matchClients.get(matchId);
      if (set) {
        set.delete(client);
        this.cleanupMatchIfEmpty(matchId);
      }
    };
    ws.on('close', removeClient);
    ws.on('error', removeClient);

    // 1. Replay every missed ball with seq > since in strict ascending order
    const missedBalls = this.repo.getBallsSince(matchId, since);
    for (const ball of missedBalls) {
      if (ball.seq > client.lastSentSeq) {
        client.lastSentSeq = ball.seq;
        this.sendRaw(ws, JSON.stringify({ type: 'ball', ...ball, replay: true }));
      }
    }

    // 2. Flush any live events buffered during replay, strictly deduping balls by seq
    const buffered = client.buffer;
    client.buffer = [];
    for (const item of buffered) {
      if (item.event.type === 'ball') {
        if (item.event.seq > client.lastSentSeq) {
          client.lastSentSeq = item.event.seq;
          this.sendRaw(ws, item.serialized);
        }
      } else {
        this.sendRaw(ws, item.serialized);
      }
    }

    // 3. Switch client to live streaming and announce caught_up
    client.replaying = false;
    this.sendRaw(
      ws,
      JSON.stringify({
        type: 'caught_up',
        matchId,
        since,
        lastSeq: client.lastSentSeq,
        replayedCount: missedBalls.length,
        connectedFans: this.getClientCount(matchId),
      })
    );
  }

  broadcast(matchId, event) {
    const clients = this.matchClients.get(matchId);
    if (!clients || clients.size === 0) return;

    // Serialize ONCE per event for fast fan-out to hundreds/thousands of sockets
    const serialized = JSON.stringify(event);

    for (const client of clients) {
      if (client.replaying) {
        client.buffer.push({ event, serialized });
        continue;
      }
      if (event.type === 'ball') {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      this.sendRaw(client.ws, serialized);
    }
  }

  getClientCount(matchId) {
    if (matchId) return this.matchClients.get(matchId)?.size || 0;
    let total = 0;
    for (const set of this.matchClients.values()) total += set.size;
    return total;
  }

  close() {
    clearInterval(this.heartbeat);
    for (const unsub of this.matchUnsubs.values()) unsub();
    this.matchUnsubs.clear();
    for (const clients of this.matchClients.values()) {
      for (const client of clients) {
        try {
          client.ws.close(1001, 'Server shutting down');
        } catch {}
      }
    }
    this.matchClients.clear();
    this.wss.close();
  }
}
