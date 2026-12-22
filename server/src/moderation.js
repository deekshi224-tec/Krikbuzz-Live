// Fast, deterministic safety net + optional LLM moderation hook.
// Catches abuse, hate speech, threats, harassment, severe profanity, and obfuscated variants
// even with zero external API keys configured (guarantees HTTP 422 works 100% reliably).

const BLOCKED_EXACT_WORDS = new Set([
  'fuck', 'fucking', 'fucked', 'fucker', 'motherfucker', 'mf',
  'shit', 'bullshit', 'asshole', 'bastard', 'bitch', 'bitches',
  'cunt', 'dickhead', 'retard', 'retarded', 'idiot', 'moron',
  'loser', 'scum', 'trash', 'whore', 'slut', 'fag', 'faggot',
  'nigger', 'nigga', 'kike', 'chink', 'paki', 'spic',
  'madarchod', 'behenchod', 'bhenchod', 'chutiya', 'bsdk', 'bc', 'mc', 'harami', 'kamina', 'gandu', 'randi',
]);

const BLOCKED_PHRASES = [
  /\bkill\s+your\s*self\b/i,
  /\bkys\b/i,
  /\bgo\s+die\b/i,
  /\bi\s+will\s+(kill|hurt|murder|beat|destroy)\s+you\b/i,
  /\bshut\s+the\s+fuck\s+up\b/i,
  /\bstfu\b/i,
  /\byou\s+are\s+(garbage|worthless|pathetic|stupid|dumb)\b/i,
  /\b(death|bomb)\s+threat\b/i,
  /\bmatch\s*fix(er|ing)?\s*(scam|fraud)\b/i,
  /\bfree\s+(crypto|bitcoin|eth|money)\b/i,
  /\b(dm|telegram|whatsapp)\s+for\s+(tips|fixed|betting)\b/i,
  // Obfuscated profanity (e.g. f*ck, sh!t, b*tch, a$$hole)
  /\bf[\W_*@#$%]*[u*@#$%]?[\W_*@#$%]*c[\W_*@#$%]*k(?:ing|er|ed)?\b/i,
  /\bs[\W_*@#$%]*h[\W_*@#$%]*[i1!*@#$%][\W_*@#$%]*t\b/i,
  /\bb[\W_*@#$%]*[i1!*@#$%][\W_*@#$%]*t[\W_*@#$%]*c[\W_*@#$%]*h\b/i,
  /\ba[\W_*@#$%]*[s$5][\W_*@#$%]*[s$5][\W_*@#$%]*h[\W_*@#$%]*[o0*][\W_*@#$%]*l[\W_*@#$%]*e\b/i,
  /\bc[\W_*@#$%]*[u*@#][\W_*@#$%]*n[\W_*@#$%]*t\b/i,
];

function normalizeForModeration(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[0@]/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[$5]/g, 's')
    .replace(/4/g, 'a')
    .replace(/7/g, 't')
    .replace(/[*_\-.~`]+/g, '')
    .replace(/(.)\1{2,}/g, '$1$1'); // collapse excessive repeats: fuuuck -> fuuck
}

export function moderateDeterministic(text) {
  const raw = String(text || '').trim();
  if (!raw) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }

  for (const re of BLOCKED_PHRASES) {
    if (re.test(raw)) {
      return {
        allowed: false,
        reason: 'Message flagged for abusive, threatening, or spam content.',
        source: 'rules',
      };
    }
  }

  const normalized = normalizeForModeration(raw);
  const tokens = normalized.split(/[^a-z]+/).filter(Boolean);
  for (const token of tokens) {
    if (BLOCKED_EXACT_WORDS.has(token)) {
      return {
        allowed: false,
        reason: 'Message contains abusive or offensive language.',
        source: 'rules',
      };
    }
    // Also check collapsed double letters (e.g. fuuck -> fuck)
    const single = token.replace(/(.)\1+/g, '$1');
    if (BLOCKED_EXACT_WORDS.has(single)) {
      return {
        allowed: false,
        reason: 'Message contains abusive or offensive language.',
        source: 'rules',
      };
    }
  }

  // Catch spaced-out obfuscations like "f u c k"
  const compact = normalized.replace(/\s+/g, '');
  for (const bad of ['fuck', 'bitch', 'asshole', 'nigger', 'madarchod', 'behenchod', 'chutiya']) {
    if (compact.includes(bad)) {
      return {
        allowed: false,
        reason: 'Message contains abusive or offensive language.',
        source: 'rules',
      };
    }
  }

  return { allowed: true, reason: null, source: 'rules' };
}

export async function moderateMessage(text, callLlmJson) {
  // Always run fast deterministic filter first (zero latency, catches obvious abuse)
  const localCheck = moderateDeterministic(text);
  if (!localCheck.allowed) {
    return localCheck;
  }

  // Optional LLM pass for subtle harassment/hate speech when API key is configured
  if (typeof callLlmJson === 'function') {
    try {
      const llmResult = await callLlmJson({
        system:
          'You are a strict live cricket chat moderator. Reply ONLY with JSON: {"allowed": boolean, "reason": string|null}. Block hate speech, slurs, harassment, threats, sexual abuse, scams, or severe insults. Allow normal sports banter like "great shot", "what a choke", "Kohli is the GOAT", "terrible bowling".',
        user: `Message: ${JSON.stringify(String(text))}`,
        maxTokens: 80,
      });
      if (llmResult && typeof llmResult.allowed === 'boolean') {
        return {
          allowed: llmResult.allowed,
          reason: llmResult.allowed ? null : llmResult.reason || 'Message flagged by AI moderation.',
          source: 'ai',
        };
      }
    } catch {
      // Fail open to deterministic result if LLM is unavailable/slow
    }
  }

  return localCheck;
}
