const crypto = require('crypto');
const axios = require('axios');

/**
 * Configurable Multi-Provider Model Catalog (December 2026)
 * Free-tier availability changes frequently; every provider & model can be overridden
 * via environment variables without code changes.
 *
 * Verified provider status (as of Dec 2026):
 * - Groq Free Tier: openai/gpt-oss-120b, qwen/qwen3.8-27b, openai/gpt-oss-20b (~30 RPM, 1,000 RPD)
 *   (Legacy Llama 3.1/3.3/4 Scout free tiers were retired by Groq in 2026)
 * - Google Gemini Free Tier: gemini-3-flash-preview / gemini-flash-latest / gemini-3.5-flash-lite
 *   (Note: free-tier quotas vary by project/region, ~5–15 RPM)
 * - Cerebras Free Trial: $5 expiring credit (30 days), fast inference on gpt-oss-120b, qwen-3-32b
 * - OpenRouter Free Models: openrouter/free router & :free model variants (25+ free models)
 */
const DEFAULT_MODEL_CATALOG = {
  groq: {
    baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
    envKey: 'GROQ_API_KEY',
    models: [
      {
        id: 'openai/gpt-oss-120b',
        tier: 'free',
        contextWindow: 131072,
        jsonMode: true,
        speed: 'very_fast',
        strengths: ['reasoning', 'structured_json', 'career_coaching', 'coding'],
        tasks: ['chat', 'resume_analysis', 'job_match', 'interview_eval', 'interview_chat', 'draft', 'moderation']
      },
      {
        id: 'qwen/qwen3.8-27b',
        tier: 'free',
        contextWindow: 131072,
        jsonMode: true,
        speed: 'very_fast',
        strengths: ['coding', 'technical_qa', 'multilingual', 'structured_json'],
        tasks: ['chat', 'resume_analysis', 'job_match', 'interview_eval', 'interview_chat', 'draft', 'moderation']
      },
      {
        id: 'openai/gpt-oss-20b',
        tier: 'free',
        contextWindow: 131072,
        jsonMode: true,
        speed: 'ultra_fast',
        strengths: ['fast_drafting', 'moderation', 'follow_up'],
        tasks: ['chat', 'draft', 'moderation', 'interview_chat']
      }
    ]
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    envKey: 'GEMINI_API_KEY',
    models: [
      {
        id: 'gemini-3-flash-preview',
        tier: 'free',
        contextWindow: 1048576,
        jsonMode: true,
        speed: 'fast',
        strengths: ['long_context', 'structured_json', 'reasoning', 'multilingual'],
        tasks: ['chat', 'resume_analysis', 'job_match', 'interview_eval', 'interview_chat', 'draft', 'moderation']
      },
      {
        id: 'gemini-flash-latest',
        tier: 'free',
        contextWindow: 1048576,
        jsonMode: true,
        speed: 'fast',
        strengths: ['long_context', 'structured_json', 'general'],
        tasks: ['chat', 'resume_analysis', 'job_match', 'interview_eval', 'interview_chat', 'draft', 'moderation']
      },
      {
        id: 'gemini-3.5-flash-lite',
        tier: 'free',
        contextWindow: 1048576,
        jsonMode: true,
        speed: 'very_fast',
        strengths: ['speed', 'low_latency', 'drafting'],
        tasks: ['chat', 'draft', 'moderation', 'interview_chat']
      }
    ]
  },
  cerebras: {
    baseUrl: 'https://api.cerebras.ai/v1/chat/completions',
    envKey: 'CEREBRAS_API_KEY',
    models: [
      {
        id: 'gpt-oss-120b',
        tier: 'free_trial',
        contextWindow: 131072,
        jsonMode: true,
        speed: 'ultra_fast',
        strengths: ['reasoning', 'speed', 'structured_json'],
        tasks: ['chat', 'resume_analysis', 'job_match', 'interview_eval', 'interview_chat', 'draft']
      },
      {
        id: 'qwen-3-32b',
        tier: 'free_trial',
        contextWindow: 65536,
        jsonMode: true,
        speed: 'ultra_fast',
        strengths: ['coding', 'speed', 'structured_json'],
        tasks: ['chat', 'draft', 'interview_chat', 'moderation']
      }
    ]
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    envKey: 'OPENROUTER_API_KEY',
    models: [
      {
        id: 'openrouter/free',
        tier: 'free',
        contextWindow: 128000,
        jsonMode: false,
        speed: 'medium',
        strengths: ['auto_router', 'resilience', 'free_pool'],
        tasks: ['chat', 'resume_analysis', 'job_match', 'interview_eval', 'interview_chat', 'draft', 'moderation']
      },
      {
        id: 'google/gemma-4-31b:free',
        tier: 'free',
        contextWindow: 131072,
        jsonMode: true,
        speed: 'medium',
        strengths: ['reasoning', 'instruction_following', 'multilingual'],
        tasks: ['chat', 'resume_analysis', 'job_match', 'interview_eval', 'interview_chat', 'draft']
      }
    ]
  }
};

/**
 * Task-specific token budgets, temperatures, and timeout configurations.
 */
const TASK_CONFIGS = {
  chat: {
    temperature: 0.45,
    maxTokens: 1600,
    maxHistoryChars: 12000,
    maxHistoryMessages: 16,
    timeoutMs: 25000,
    cacheTtlMs: 0,
    providerOrder: ['groq', 'gemini', 'cerebras', 'openrouter']
  },
  resume_analysis: {
    temperature: 0.15,
    maxTokens: 3200,
    maxHistoryChars: 36000,
    maxHistoryMessages: 4,
    timeoutMs: 40000,
    cacheTtlMs: 10 * 60 * 1000,
    providerOrder: ['gemini', 'groq', 'cerebras', 'openrouter']
  },
  job_match: {
    temperature: 0.15,
    maxTokens: 1400,
    maxHistoryChars: 20000,
    maxHistoryMessages: 4,
    timeoutMs: 25000,
    cacheTtlMs: 10 * 60 * 1000,
    providerOrder: ['groq', 'gemini', 'cerebras', 'openrouter']
  },
  interview_eval: {
    temperature: 0.2,
    maxTokens: 1600,
    maxHistoryChars: 24000,
    maxHistoryMessages: 4,
    timeoutMs: 30000,
    cacheTtlMs: 0,
    providerOrder: ['gemini', 'groq', 'cerebras', 'openrouter']
  },
  interview_chat: {
    temperature: 0.5,
    maxTokens: 900,
    maxHistoryChars: 12000,
    maxHistoryMessages: 16,
    timeoutMs: 20000,
    cacheTtlMs: 0,
    providerOrder: ['groq', 'cerebras', 'gemini', 'openrouter']
  },
  draft: {
    temperature: 0.55,
    maxTokens: 400,
    maxHistoryChars: 6000,
    maxHistoryMessages: 4,
    timeoutMs: 15000,
    cacheTtlMs: 0,
    providerOrder: ['groq', 'cerebras', 'gemini', 'openrouter']
  },
  moderation: {
    temperature: 0.0,
    maxTokens: 200,
    maxHistoryChars: 4000,
    maxHistoryMessages: 4,
    timeoutMs: 10000,
    cacheTtlMs: 5 * 60 * 1000,
    providerOrder: ['groq', 'gemini', 'cerebras', 'openrouter']
  }
};

// Circuit breaker & telemetry state (in-memory per process; safe across instances)
const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 60 * 1000; // 1 minute cooldown before half-open retry
const MAX_TRANSIENT_RETRIES = 1; // Bounded retry with exponential backoff per model
const MAX_CACHE_ENTRIES = 100;

const providerHealth = new Map();
const responseCache = new Map();

function getHealthRecord(key) {
  if (!providerHealth.has(key)) {
    providerHealth.set(key, {
      requests: 0,
      successes: 0,
      failures: 0,
      consecutiveFailures: 0,
      openUntil: 0,
      totalLatencyMs: 0,
      lastErrorStatus: null,
      lastErrorAt: null,
      lastSuccessAt: null
    });
  }
  return providerHealth.get(key);
}

function isCircuitOpen(key) {
  const rec = getHealthRecord(key);
  if (rec.openUntil > Date.now()) {
    return true;
  }
  return false;
}

function recordSuccess(key, latencyMs) {
  const rec = getHealthRecord(key);
  rec.requests += 1;
  rec.successes += 1;
  rec.consecutiveFailures = 0;
  rec.openUntil = 0;
  rec.totalLatencyMs += latencyMs;
  rec.lastSuccessAt = new Date().toISOString();
}

function recordFailure(key, status, isAuthError = false) {
  const rec = getHealthRecord(key);
  rec.requests += 1;
  rec.failures += 1;
  rec.consecutiveFailures += 1;
  rec.lastErrorStatus = status || 'network';
  rec.lastErrorAt = new Date().toISOString();

  // Auth errors immediately open a longer cooldown so we don't hammer with a bad key
  if (isAuthError) {
    rec.openUntil = Date.now() + 5 * 60 * 1000;
  } else if (rec.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
    rec.openUntil = Date.now() + CIRCUIT_COOLDOWN_MS;
  }
}

function getProviderHealthSnapshot() {
  const now = Date.now();
  const providers = {};
  for (const [providerName, cfg] of Object.entries(DEFAULT_MODEL_CATALOG)) {
    const configured = Boolean(process.env[cfg.envKey]?.trim());
    const modelStats = getProviderModels(providerName).map((modelId) => {
      const key = `${providerName}:${modelId}`;
      const rec = getHealthRecord(key);
      return {
        model: modelId,
        requests: rec.requests,
        successes: rec.successes,
        failures: rec.failures,
        avgLatencyMs: rec.successes > 0 ? Math.round(rec.totalLatencyMs / rec.successes) : null,
        circuitOpen: rec.openUntil > now,
        lastErrorStatus: rec.lastErrorStatus,
        lastSuccessAt: rec.lastSuccessAt
      };
    });
    providers[providerName] = {
      configured,
      models: modelStats
    };
  }
  return {
    cacheEntries: responseCache.size,
    providers
  };
}

function resetProviderHealth() {
  providerHealth.clear();
  responseCache.clear();
}

function getProviderModels(providerName, task = null) {
  const cfg = DEFAULT_MODEL_CATALOG[providerName];
  if (!cfg) return [];

  const envSingle = process.env[`${providerName.toUpperCase()}_MODEL`]?.trim();
  const envListRaw = process.env[`${providerName.toUpperCase()}_MODELS`]?.trim();
  const envList = envListRaw ? envListRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];

  const catalogIds = cfg.models
    .filter((m) => !task || !m.tasks || m.tasks.includes(task))
    .map((m) => m.id);

  const merged = [envSingle, ...envList, ...catalogIds].filter(Boolean);
  return [...new Set(merged)];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err) {
  const status = err?.response?.status;
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const code = err?.code;
  return code === 'ECONNABORTED' || code === 'ETIMEDOUT' || code === 'ECONNRESET' || code === 'EAI_AGAIN';
}

function computeCacheKey(task, messages, systemInstruction, jsonMode) {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify({ task, jsonMode, systemInstruction: systemInstruction || '', messages }));
  return hash.digest('hex');
}

function getCachedResponse(key, ttlMs) {
  if (!ttlMs || ttlMs <= 0) return null;
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    responseCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedResponse(key, value, ttlMs) {
  if (!ttlMs || ttlMs <= 0 || !value) return;
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs
  });
}

/**
 * Sanitizes and trims conversation history so requests stay within provider context budgets
 * while always preserving the latest user turn and system instruction.
 */
function trimHistoryToBudget(messages = [], maxMessages = 16, maxChars = 12000) {
  if (!Array.isArray(messages) || messages.length === 0) return [];

  const systemMessages = [];
  const conversational = [];

  for (const msg of messages) {
    if (!msg) continue;
    const rawRole = String(msg.role || '').toLowerCase();
    const content = String(msg.content ?? msg.text ?? '').trim();
    if (!content) continue;

    if (rawRole === 'system') {
      systemMessages.push({ role: 'system', content });
    } else if (rawRole === 'user' || rawRole === 'assistant' || rawRole === 'model') {
      conversational.push({
        role: rawRole === 'model' ? 'assistant' : rawRole,
        content
      });
    }
  }

  if (conversational.length === 0) return systemMessages;

  // Always retain the most recent turns within both message-count and char budgets
  const kept = [];
  let charBudget = Math.max(500, maxChars - systemMessages.reduce((sum, m) => sum + m.content.length, 0));

  for (let i = conversational.length - 1; i >= 0 && kept.length < maxMessages; i -= 1) {
    const msg = conversational[i];
    if (kept.length > 0 && msg.content.length > charBudget) {
      break;
    }
    const trimmedContent = msg.content.length > charBudget
      ? msg.content.slice(0, charBudget)
      : msg.content;
    kept.unshift({ role: msg.role, content: trimmedContent });
    charBudget -= trimmedContent.length;
  }

  return [...systemMessages, ...kept];
}

/**
 * Ensures the messages array starts with the given systemInstruction when provided.
 */
function buildMessagesWithSystem(messages, systemInstruction) {
  const cleaned = trimHistoryToBudget(messages, 40, 48000);
  if (!systemInstruction) return cleaned;
  const hasSameSystem = cleaned.some((m) => m.role === 'system' && m.content === systemInstruction);
  if (hasSameSystem) return cleaned;
  const nonSystem = cleaned.filter((m) => m.role !== 'system');
  return [{ role: 'system', content: systemInstruction }, ...nonSystem];
}

/**
 * Safely parses JSON from an LLM response (stripping markdown code fences if present).
 */
function extractJsonObject(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  let cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) cleaned = match[0];
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Generic OpenAI-compatible chat completions caller (used by Groq, Cerebras, OpenRouter).
 */
async function callOpenAICompatibleProvider(providerName, messages, options = {}) {
  const cfg = DEFAULT_MODEL_CATALOG[providerName];
  if (!cfg) throw new Error(`Unknown AI provider: ${providerName}`);

  const apiKey = process.env[cfg.envKey]?.trim();
  if (!apiKey) throw new Error(`${providerName} API key not configured`);

  const {
    systemInstruction = null,
    requestedModel = null,
    temperature = 0.45,
    maxTokens = 1600,
    timeoutMs = 25000,
    jsonMode = false,
    task = null
  } = options;

  const baseModels = getProviderModels(providerName, task);
  const modelsToTry = requestedModel
    ? [requestedModel, ...baseModels.filter((m) => m !== requestedModel)]
    : baseModels;

  let preparedMessages = buildMessagesWithSystem(messages, systemInstruction);
  if (jsonMode && !preparedMessages.some((m) => /json/i.test(m.content || ''))) {
    preparedMessages = [
      ...preparedMessages,
      { role: 'system', content: 'Respond strictly with a single valid JSON object.' }
    ];
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json'
  };
  if (providerName === 'openrouter') {
    headers['HTTP-Referer'] = process.env.FRONTEND_URL || 'https://alumnex-connect.onrender.com';
    headers['X-Title'] = 'Alumnex Connect';
  }

  let lastError = null;

  for (const model of modelsToTry) {
    const healthKey = `${providerName}:${model}`;
    if (isCircuitOpen(healthKey)) {
      continue;
    }

    const modelMeta = cfg.models.find((m) => m.id === model);
    const supportsJsonFormat = modelMeta ? modelMeta.jsonMode !== false : true;

    for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt += 1) {
      const startMs = Date.now();
      try {
        const payload = {
          model,
          messages: preparedMessages,
          temperature,
          max_tokens: maxTokens
        };
        if (jsonMode && supportsJsonFormat) {
          payload.response_format = { type: 'json_object' };
        }

        const response = await axios.post(cfg.baseUrl, payload, { headers, timeout: timeoutMs });
        const content = response.data?.choices?.[0]?.message?.content;
        const latencyMs = Date.now() - startMs;

        if (!content || !String(content).trim()) {
          throw new Error(`Empty response from ${providerName}:${model}`);
        }
        if (jsonMode && !extractJsonObject(content)) {
          throw new Error(`Invalid JSON returned by ${providerName}:${model}`);
        }

        recordSuccess(healthKey, latencyMs);
        return {
          text: String(content),
          provider: providerName,
          model,
          latencyMs,
          usage: response.data?.usage || null,
          isFallback: false
        };
      } catch (err) {
        lastError = err;
        const status = err?.response?.status;
        const errMsg = err?.response?.data?.error?.message || err.message;
        const isAuth = status === 401 || status === 403;

        recordFailure(healthKey, status, isAuth);
        console.warn(`[AI:${providerName}] ${model} attempt ${attempt + 1} failed (${status || 'error'}): ${errMsg}`);

        if (isAuth) {
          throw err;
        }
        if (attempt < MAX_TRANSIENT_RETRIES && isTransientError(err)) {
          const backoffMs = Math.min(2000, 350 * Math.pow(2, attempt) + Math.floor(Math.random() * 150));
          await sleep(backoffMs);
          continue;
        }
        break;
      }
    }
  }

  throw lastError || new Error(`All ${providerName} models failed or circuit breaker open`);
}

// 1. Call Groq (backward-compatible signature returns string)
async function callGroq(messages, requestedModel = null, temperature = 0.45, jsonMode = false, systemInstruction = null) {
  const result = await callOpenAICompatibleProvider('groq', messages, {
    systemInstruction,
    requestedModel,
    temperature,
    jsonMode
  });
  return result.text;
}

// 2. Call Cerebras (backward-compatible helper)
async function callCerebras(messages, requestedModel = null, temperature = 0.45, jsonMode = false, systemInstruction = null) {
  const result = await callOpenAICompatibleProvider('cerebras', messages, {
    systemInstruction,
    requestedModel,
    temperature,
    jsonMode
  });
  return result.text;
}

// 3. Call OpenRouter free models
async function callOpenRouter(messages, requestedModel = null, temperature = 0.45, jsonMode = false, systemInstruction = null) {
  const result = await callOpenAICompatibleProvider('openrouter', messages, {
    systemInstruction,
    requestedModel,
    temperature,
    jsonMode
  });
  return result.text;
}

// 4. Call Google Gemini
async function callGeminiInternal(messages, systemInstruction, options = {}) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('Gemini API key not configured');

  const {
    temperature = 0.45,
    maxTokens = 1600,
    timeoutMs = 25000,
    jsonMode = false,
    task = null
  } = options;

  const trimmed = trimHistoryToBudget(messages, 40, 48000);
  const contents = [];
  for (const msg of trimmed) {
    if (msg.role !== 'system') {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content || '' }]
      });
    }
  }
  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: 'Hello' }] });
  }

  const effectiveSystem = systemInstruction || trimmed.find((m) => m.role === 'system')?.content || null;
  const payload = {
    contents,
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens
    }
  };
  if (effectiveSystem) {
    payload.systemInstruction = {
      role: 'system',
      parts: [{ text: effectiveSystem }]
    };
  }
  if (jsonMode) {
    payload.generationConfig.responseMimeType = 'application/json';
  }

  const modelsToTry = getProviderModels('gemini', task);
  let lastError = null;

  for (const model of modelsToTry) {
    const healthKey = `gemini:${model}`;
    if (isCircuitOpen(healthKey)) {
      continue;
    }

    for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt += 1) {
      const startMs = Date.now();
      try {
        const response = await axios.post(
          `${DEFAULT_MODEL_CATALOG.gemini.baseUrl}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          payload,
          {
            headers: { 'Content-Type': 'application/json' },
            timeout: timeoutMs
          }
        );

        const candidate = response.data?.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        const text = parts.map((p) => p.text || '').join('').trim();
        const latencyMs = Date.now() - startMs;

        if (!text) {
          throw new Error(`Empty response from gemini:${model}`);
        }
        if (jsonMode && !extractJsonObject(text)) {
          throw new Error(`Invalid JSON returned by gemini:${model}`);
        }

        recordSuccess(healthKey, latencyMs);
        return {
          text,
          provider: 'gemini',
          model,
          latencyMs,
          usage: response.data?.usageMetadata || null,
          isFallback: false
        };
      } catch (err) {
        lastError = err;
        const status = err?.response?.status;
        const errMsg = err?.response?.data?.error?.message || err.message;
        const isAuth = status === 401 || status === 403;

        recordFailure(healthKey, status, isAuth);
        console.warn(`[AI:gemini] ${model} attempt ${attempt + 1} failed (${status || 'error'}): ${errMsg}`);

        if (isAuth) {
          throw err;
        }
        if (attempt < MAX_TRANSIENT_RETRIES && isTransientError(err)) {
          const backoffMs = Math.min(2000, 350 * Math.pow(2, attempt) + Math.floor(Math.random() * 150));
          await sleep(backoffMs);
          continue;
        }
        break;
      }
    }
  }

  throw lastError || new Error('All Gemini models failed or circuit breaker open');
}

async function callGemini(messages, systemInstruction, jsonMode = false) {
  const result = await callGeminiInternal(messages, systemInstruction, { jsonMode });
  return result.text;
}

/**
 * Comprehensive Alumnex Connect Site Links Reference
 */
const ALUMNEX_LINKS = {
  dashboard: '[Dashboard](/dashboard)',
  profile: '[Profile](/profile)',
  network: '[Alumni Network](/network)',
  mentorship: '[Mentorship Hub](/mentorship)',
  businesses: '[Startups & Businesses](/businesses)',
  techHub: '[Tech Hub](/tech-hub)',
  forum: '[Discussion Forum](/forum)',
  chat: '[Messages & Video Chat](/chat)',
  jobs: '[Job Portal](/jobs)',
  careerBoard: '[Career Board](/career-board)',
  events: '[Events & Contests](/events)',
  projects: '[Project Showcase](/projects)',
  collab: '[Project Collaboration](/project-collaboration)',
  resume: '[AI Resume Analyzer](/resume)',
  devpulse: '[DevPulse Analytics](/devpulse)',
  leaderboard: '[Campus Leaderboard](/leaderboard)',
  activity: '[Activity Hub](/activity)',
  settings: '[Account Settings](/settings)',
  feedback: '[Feedback](/feedback)',
  help: '[Help Centre](/help-centre)'
};

/**
 * Offline Smart Fallback Engine: Works 100% locally with zero external API keys.
 * Clearly scoped to accurate navigation, ATS guidance, and realistic career coaching
 * without fabricating jobs, salaries, or live AI claims.
 */
function generateSmartFallbackReply(messages = []) {
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const q = lastUserMsg.toLowerCase().trim();

  if (
    q.includes('what ai') || q.includes('which ai') || q.includes('what model') ||
    q.includes('who are you') || q.includes('how do you work') || q.includes('api key')
  ) {
    return `### Alumnex Connect AI Career Mentor (Offline Fallback Active)

I am the **Alumnex Connect AI Career Mentor & Platform Navigator**.

**Configured Multi-Provider Architecture:**
1. **Groq Cloud** (\`openai/gpt-oss-120b\`, \`qwen/qwen3.8-27b\`, \`openai/gpt-oss-20b\`) — low-latency primary chat & structured JSON.
2. **Google Gemini** (\`gemini-3-flash-preview\`, \`gemini-flash-latest\`, \`gemini-3.5-flash-lite\`) — long-context resume analysis & failover.
3. **Cerebras** (\`gpt-oss-120b\`, \`qwen-3-32b\`) — optional high-speed failover when configured.
4. **OpenRouter Free Pool** (\`openrouter/free\`, \`google/gemma-4-31b:free\`) — optional additional free-tier resilience.
5. **Local Heuristic Engine** — currently responding because live provider APIs are unavailable or not configured.

How can I help you navigate Alumnex Connect or plan your next career step?`;
  }

  if (q.includes('resume') || q.includes('cv') || q.includes('ats')) {
    return `### Resume & ATS Readiness Checklist

*Note: I am currently in offline guidance mode. For an evidence-based score of your actual PDF/DOCX resume, upload it in the ${ALUMNEX_LINKS.resume}.*

1. **Quantify real impact** — pair action verbs with verified metrics (latency reduced, users served, tests added). Never invent numbers.
2. **Match target-role keywords** — mirror tools and concepts you genuinely used that appear in the job description.
3. **Keep formatting ATS-safe** — single-column layout, standard headings (Summary, Education, Experience, Projects, Skills), no tables or embedded text images.
4. **Check completeness** — email, phone/LinkedIn/GitHub, graduation year, and concise bullet points (1–2 lines each).

Upload your PDF or DOCX in the ${ALUMNEX_LINKS.resume} to run the full 18-point evaluation.`;
  }

  if (q.includes('job') || q.includes('intern') || q.includes('hire') || q.includes('placement') || q.includes('referral')) {
    return `### Jobs, Internships & Alumni Referrals

I cannot look up live job listings or salary figures in offline mode, but you can explore verified openings directly:

* **Jobs Portal**: Browse active listings posted by alumni and partners on ${ALUMNEX_LINKS.jobs}.
* **Career Board**: Track your application pipeline on ${ALUMNEX_LINKS.careerBoard}.
* **Alumni Referrals**: Search alumni by company and department on ${ALUMNEX_LINKS.network} before sending a tailored note.
* **Resume Check**: Tailor your resume with ${ALUMNEX_LINKS.resume} before applying.`;
  }

  if (q.includes('mentor') || q.includes('senior') || q.includes('alumni') || q.includes('network')) {
    return `### Alumni Mentorship & Networking

* **Find a Mentor**: Filter alumni mentors by domain and experience on the ${ALUMNEX_LINKS.mentorship}.
* **Alumni Directory**: Search by graduation year, department, or company on the ${ALUMNEX_LINKS.network}.
* **Outreach tip**: Mention a specific shared connection, what you are working on, and a concrete 15–20 minute question.`;
  }

  if (q.includes('event') || q.includes('contest') || q.includes('hackathon') || q.includes('codeforces')) {
    return `### Events, Hackathons & Coding Contests

* View campus events, webinars, and aggregated coding contests on ${ALUMNEX_LINKS.events}.
* Find teammates for hackathons or side projects on ${ALUMNEX_LINKS.collab}.`;
  }

  if (q.includes('devpulse') || q.includes('github') || q.includes('leetcode') || q.includes('streak')) {
    return `### DevPulse & Developer Activity

* Track GitHub contributions and LeetCode problem counts on ${ALUMNEX_LINKS.devpulse}.
* Compare community standings on the ${ALUMNEX_LINKS.leaderboard}.
* Set daily/weekly coding goals on the ${ALUMNEX_LINKS.activity}.`;
  }

  if (q.includes('leaderboard') || q.includes('rank') || q.includes('points')) {
    return `### Campus & Alumni Leaderboard

Check your developer activity and community contribution rankings on the ${ALUMNEX_LINKS.leaderboard}.`;
  }

  if (q.includes('project') || q.includes('collab') || q.includes('team') || q.includes('showcase')) {
    return `### Projects & Collaboration

* Showcase deployed applications and repositories on ${ALUMNEX_LINKS.projects}.
* Recruit project or hackathon teammates on ${ALUMNEX_LINKS.collab}.`;
  }

  if (q.includes('startup') || q.includes('business') || q.includes('founder') || q.includes('entrepreneur')) {
    return `### Alumni Startups & Business Directory

Explore alumni-founded startups and ventures on ${ALUMNEX_LINKS.businesses}.`;
  }

  if (q.includes('tech hub') || q.includes('forum') || q.includes('discussion')) {
    return `### Tech Hub & Discussion Forum

* Publish or read technical articles on ${ALUMNEX_LINKS.techHub}.
* Ask technical or career questions on the ${ALUMNEX_LINKS.forum}.`;
  }

  if (q.includes('chat') || q.includes('message') || q.includes('video call') || q.includes('call')) {
    return `### Messaging & Video Calling

Use real-time chat and 1-on-1 voice/video calling on ${ALUMNEX_LINKS.chat}.`;
  }

  if (q.includes('setting') || q.includes('theme') || q.includes('2fa') || q.includes('mfa') || q.includes('password') || q.includes('security')) {
    return `### Account Settings & Security

* Manage Two-Factor Authentication (TOTP), recovery codes, trusted devices, and passwords in ${ALUMNEX_LINKS.settings}.
* Update your bio, department, and profile details on ${ALUMNEX_LINKS.profile}.`;
  }

  if (q.includes('help') || q.includes('support') || q.includes('faq') || q.includes('bug') || q.includes('feedback')) {
    return `### Help Centre & Feedback

* Browse guides and FAQs in the ${ALUMNEX_LINKS.help}.
* Report bugs or suggest improvements on ${ALUMNEX_LINKS.feedback}.`;
  }

  if (q.includes('sitemap') || q.includes('all links') || q.includes('all pages') || q.includes('navigate') || q.includes('features')) {
    return `### Alumnex Connect Navigation Map

| Category | Pages |
| :--- | :--- |
| **Main** | ${ALUMNEX_LINKS.dashboard} • ${ALUMNEX_LINKS.profile} • ${ALUMNEX_LINKS.settings} |
| **Connect** | ${ALUMNEX_LINKS.network} • ${ALUMNEX_LINKS.mentorship} • ${ALUMNEX_LINKS.businesses} • ${ALUMNEX_LINKS.chat} |
| **Knowledge** | ${ALUMNEX_LINKS.techHub} • ${ALUMNEX_LINKS.forum} |
| **Career** | ${ALUMNEX_LINKS.jobs} • ${ALUMNEX_LINKS.careerBoard} • ${ALUMNEX_LINKS.resume} |
| **Collaborate** | ${ALUMNEX_LINKS.projects} • ${ALUMNEX_LINKS.collab} • ${ALUMNEX_LINKS.events} |
| **Engagement** | ${ALUMNEX_LINKS.devpulse} • ${ALUMNEX_LINKS.leaderboard} • ${ALUMNEX_LINKS.activity} |
| **Support** | ${ALUMNEX_LINKS.help} • ${ALUMNEX_LINKS.feedback} |`;
  }

  if (q.includes('interview') || q.includes('star method') || q.includes('behavioral') || q.includes('system design')) {
    return `### Technical & Behavioral Interview Prep

1. **Behavioral (STAR):** State **Situation**, **Task**, concrete **Action**, and verified **Result**.
2. **Coding:** Clarify constraints and edge cases first, state time/space complexity, then implement cleanly and trace an example.
3. **System Design:** Cover requirements, API/data model, read/write scaling, caching (e.g., Redis), failure modes, and security.

Practice 1-on-1 with an alumnus via ${ALUMNEX_LINKS.mentorship}.`;
  }

  return `### Alumnex Connect AI Mentor (Offline Fallback Mode)

I am currently running in offline fallback mode because live AI provider APIs are temporarily unavailable or not configured, so I cannot generate custom live analysis for: *"${lastUserMsg.slice(0, 120)}${lastUserMsg.length > 120 ? '...' : ''}"*.

Here is what works right now:
* **Resume Analysis (Deterministic 18-Point Engine):** ${ALUMNEX_LINKS.resume}
* **Browse Jobs & Internships:** ${ALUMNEX_LINKS.jobs}
* **Connect with Alumni Mentors:** ${ALUMNEX_LINKS.mentorship}
* **Track Coding Stats:** ${ALUMNEX_LINKS.devpulse}
* **Platform Map:** Ask *"show all pages"* for every link.`;
}

/**
 * Honest offline JSON fallback (never fabricates resume skills or inflated ATS scores).
 */
function generateSmartFallbackJSON(messages = [], systemInstruction = '') {
  const combined = `${systemInstruction} ${messages.map((m) => m.content || '').join(' ')}`.toLowerCase();

  if (combined.includes('istoxic') || combined.includes('moderation')) {
    return JSON.stringify({ isToxic: false, reason: 'Allowed (offline fallback)' });
  }
  if (combined.includes('atsscore') || combined.includes('resume')) {
    return JSON.stringify({
      error: 'LIVE_AI_UNAVAILABLE',
      message: 'Live AI providers unavailable; use deterministic resumeEngine analysis instead.'
    });
  }
  if (combined.includes('matchscore') || combined.includes('student skills')) {
    return JSON.stringify({
      matchScore: null,
      verdict: 'Unavailable (Offline Mode)',
      strengths: [],
      weaknesses: ['Live AI provider is currently unavailable to compute a semantic job match.'],
      isFallback: true
    });
  }
  if (combined.includes('interview')) {
    return JSON.stringify({
      score: null,
      feedback: 'Live AI evaluation is currently unavailable. Please review your answers using the STAR structure and retry once the AI service recovers.',
      strengths: [],
      weaknesses: [],
      tips: ['Include concrete actions, trade-offs, and measurable outcomes in each response.'],
      isFallback: true
    });
  }
  return JSON.stringify({ message: 'Live AI unavailable (offline fallback)', isFallback: true });
}

/**
 * Full task-aware multi-provider orchestrator with circuit breakers, bounded exponential backoff,
 * optional short-TTL caching, token budgeting, and structured telemetry.
 */
const inFlightAIRequests = new Map();

async function callAI(messages, options = {}) {
  const {
    task = 'chat',
    systemInstruction = null,
    jsonMode = false,
    providerOrder = null,
    temperature = null,
    maxTokens = null,
    timeoutMs = null,
    useCache = null
  } = options;

  const taskCfg = TASK_CONFIGS[task] || TASK_CONFIGS.chat;
  const effTemp = temperature !== null ? temperature : taskCfg.temperature;
  const effMaxTokens = maxTokens !== null ? maxTokens : taskCfg.maxTokens;
  const effTimeoutMs = timeoutMs !== null ? timeoutMs : taskCfg.timeoutMs;
  const effOrder = Array.isArray(providerOrder) && providerOrder.length > 0
    ? providerOrder
    : taskCfg.providerOrder;
  const effCacheTtl = useCache === false ? 0 : (useCache === true ? Math.max(taskCfg.cacheTtlMs, 5 * 60 * 1000) : taskCfg.cacheTtlMs);

  const trimmedMessages = trimHistoryToBudget(messages, taskCfg.maxHistoryMessages, taskCfg.maxHistoryChars);
  const cacheKey = effCacheTtl > 0 ? computeCacheKey(task, trimmedMessages, systemInstruction, jsonMode) : null;

  if (cacheKey) {
    const cached = getCachedResponse(cacheKey, effCacheTtl);
    if (cached) {
      return { ...cached, cacheHit: true };
    }
    if (inFlightAIRequests.has(cacheKey)) {
      const shared = await inFlightAIRequests.get(cacheKey);
      return { ...shared, cacheHit: true };
    }
  }

  const executeCall = async () => {
    const attempts = [];

    for (const providerName of effOrder) {
      const cfg = DEFAULT_MODEL_CATALOG[providerName];
      if (!cfg || !process.env[cfg.envKey]?.trim()) {
        continue;
      }

      try {
        const result = providerName === 'gemini'
          ? await callGeminiInternal(trimmedMessages, systemInstruction, {
              temperature: effTemp,
              maxTokens: effMaxTokens,
              timeoutMs: effTimeoutMs,
              jsonMode,
              task
            })
          : await callOpenAICompatibleProvider(providerName, trimmedMessages, {
              systemInstruction,
              temperature: effTemp,
              maxTokens: effMaxTokens,
              timeoutMs: effTimeoutMs,
              jsonMode,
              task
            });

        if (result?.text) {
          const finalResult = { ...result, task, attempts, cacheHit: false };
          if (cacheKey) {
            setCachedResponse(cacheKey, finalResult, effCacheTtl);
          }
          return finalResult;
        }
      } catch (err) {
        attempts.push({
          provider: providerName,
          status: err?.response?.status || 'error',
          message: err?.response?.data?.error?.message || err.message
        });
      }
    }

    // Honest offline fallback when all providers are unconfigured, circuit-open, or failed
    const fallbackText = jsonMode
      ? generateSmartFallbackJSON(trimmedMessages, systemInstruction || '')
      : generateSmartFallbackReply(trimmedMessages);

    return {
      text: fallbackText,
      provider: 'offline-fallback',
      model: 'local-heuristic',
      latencyMs: 0,
      usage: null,
      task,
      attempts,
      isFallback: true,
      cacheHit: false
    };
  };

  if (!cacheKey) {
    return executeCall();
  }

  const promise = executeCall().finally(() => {
    inFlightAIRequests.delete(cacheKey);
  });
  inFlightAIRequests.set(cacheKey, promise);
  return promise;
}

/**
 * Backward-compatible wrapper returning plain text/JSON string.
 */
async function callAIWithFallback(messages, systemInstruction, jsonMode = false, task = null) {
  const inferredTask = task || (jsonMode ? 'job_match' : 'chat');
  const result = await callAI(messages, {
    task: inferredTask,
    systemInstruction,
    jsonMode
  });
  return result.text;
}

module.exports = {
  DEFAULT_MODEL_CATALOG,
  TASK_CONFIGS,
  ALUMNEX_LINKS,
  callGroq,
  callGemini,
  callCerebras,
  callOpenRouter,
  callAI,
  callAIWithFallback,
  generateSmartFallbackReply,
  generateSmartFallbackJSON,
  trimHistoryToBudget,
  extractJsonObject,
  getProviderHealthSnapshot,
  resetProviderHealth,
  getProviderModels
};
