import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(rootDir, '.env'));

const toInt = (val, fallback) => {
  const n = Number.parseInt(String(val ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
};

const toBool = (val, fallback) => {
  if (val === undefined || val === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(val).toLowerCase());
};

const rawSecret = process.env.AUTH_SECRET;
const ephemeralSecret = crypto.randomBytes(32).toString('hex');

export const config = {
  rootDir,
  serverDir: path.resolve(__dirname, '..'),
  clientDistDir: path.join(rootDir, 'client', 'dist'),
  port: toInt(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  dbPath: process.env.DB_PATH
    ? path.resolve(rootDir, process.env.DB_PATH)
    : path.join(rootDir, 'data', 'krikbuzz.db'),
  authSecret: rawSecret || ephemeralSecret,
  usingEphemeralSecret: !rawSecret,
  tokenTtlSeconds: toInt(process.env.TOKEN_TTL_SECONDS, 60 * 60 * 24 * 7),
  corsOrigin: process.env.CORS_ORIGIN || '*',

  adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@12345',
  demoFanEmail: (process.env.DEMO_FAN_EMAIL || 'fan@krikbuzz.live').toLowerCase(),
  demoFanPassword: process.env.DEMO_FAN_PASSWORD || 'Fan@12345',

  simEnabled: toBool(process.env.SIM_ENABLED, true),
  simIntervalMs: Math.max(500, toInt(process.env.SIM_INTERVAL_MS, 2500)),
  simCyclePauseMs: Math.max(1000, toInt(process.env.SIM_CYCLE_PAUSE_MS, 6000)),
  simInningsBreakMs: Math.max(500, toInt(process.env.SIM_INNINGS_BREAK_MS, 4000)),
  demoOvers: Math.min(20, Math.max(2, toInt(process.env.DEMO_OVERS, 6))),

  redisUrl: process.env.REDIS_URL || '',
  instanceId: process.env.INSTANCE_ID || `node-${process.pid}-${crypto.randomBytes(3).toString('hex')}`,

  ai: {
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
    openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
    openrouterModel: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    timeoutMs: toInt(process.env.AI_TIMEOUT_MS, 4500),
  },
};
