import { EventEmitter } from 'node:events';
import { config } from './config.js';

const CHANNEL_PREFIX = 'krikbuzz:match:';

export class EventBus {
  constructor() {
    this.local = new EventEmitter();
    this.local.setMaxListeners(0);
    this.redisEnabled = false;
    this.redisConnected = false;
    this.pub = null;
    this.sub = null;
    this.instanceId = config.instanceId;
  }

  async init() {
    if (!config.redisUrl) {
      return;
    }
    try {
      const { createClient } = await import('redis');
      this.pub = createClient({ url: config.redisUrl });
      this.sub = createClient({ url: config.redisUrl });

      this.pub.on('error', (err) => console.error('[Redis pub]', err.message));
      this.sub.on('error', (err) => console.error('[Redis sub]', err.message));

      await Promise.all([this.pub.connect(), this.sub.connect()]);
      await this.sub.pSubscribe(`${CHANNEL_PREFIX}*`, (raw, channel) => {
        try {
          const envelope = JSON.parse(raw);
          // Skip events already emitted locally by this exact instance to avoid duplicates
          if (envelope.origin === this.instanceId) return;
          const matchId = channel.slice(CHANNEL_PREFIX.length);
          this.local.emit(`match:${matchId}`, envelope.event);
        } catch (err) {
          console.error('[Redis parse]', err.message);
        }
      });

      this.redisEnabled = true;
      this.redisConnected = true;
      console.log(`[EventBus] Connected to Redis pub/sub (${this.instanceId})`);
    } catch (err) {
      console.warn('[EventBus] Redis unavailable, falling back to local bus:', err.message);
      this.redisEnabled = false;
      this.redisConnected = false;
    }
  }

  publish(matchId, event) {
    // Always deliver locally immediately (<1ms)
    this.local.emit(`match:${matchId}`, event);

    // Fan out across peer instances via Redis pub/sub when enabled
    if (this.redisConnected && this.pub) {
      const envelope = JSON.stringify({ origin: this.instanceId, event });
      this.pub.publish(`${CHANNEL_PREFIX}${matchId}`, envelope).catch((err) => {
        console.error('[Redis publish]', err.message);
      });
    }
  }

  subscribe(matchId, handler) {
    const key = `match:${matchId}`;
    this.local.on(key, handler);
    return () => this.local.off(key, handler);
  }

  async close() {
    this.local.removeAllListeners();
    if (this.pub?.isOpen) await this.pub.quit().catch(() => {});
    if (this.sub?.isOpen) await this.sub.quit().catch(() => {});
    this.redisConnected = false;
  }
}
