'use strict';
// All settings come from environment variables, are checked once at start-up, and are then read-only.
const path = require('path');
const root = path.join(__dirname, '..');

function int(env, name, fallback, min = 0) {
  if (env[name] === undefined || env[name] === '') return fallback;
  const n = Number(env[name]);
  if (!Number.isInteger(n) || n < min) throw new Error(`${name} must be a whole number of at least ${min} (got "${env[name]}")`);
  return n;
}

function loadConfig(env = process.env, overrides = {}) {
  const levels = ['debug', 'info', 'warn', 'error', 'silent'];
  const logLevel = env.QUIET ? 'silent' : (env.LOG_LEVEL || 'info');
  if (!levels.includes(logLevel)) throw new Error(`LOG_LEVEL must be one of: ${levels.join(', ')}`);
  const corsOrigins = (env.CORS_ORIGIN || '*').split(',').map(s => s.trim()).filter(Boolean);
  // pages allowed to manage training: the local chat screen, unless told otherwise
  const platformOrigins = (env.PLATFORM_ORIGINS || (corsOrigins.includes('*') ? 'http://localhost:5173,http://127.0.0.1:5173' : corsOrigins.join(','))).split(',').map(s => s.trim()).filter(Boolean);
  const llmUrl = env.LLM_URL || '';
  if (llmUrl && !/^https?:\/\/[^\s]+$/.test(llmUrl)) throw new Error(`LLM_URL must be an http or https address (got "${llmUrl}")`);
  return Object.freeze({
    llmUrl, llmTimeoutMs: int(env, 'LLM_TIMEOUT_MS', 120_000, 1),
    platform: env.PLATFORM === '1', authRequired: env.AUTH === 'required', platformOrigins, maxDataset: 200_000,
    port: int(env, 'PORT', 3000, 0), host: env.HOST || '127.0.0.1',
    paceMs: int(env, 'PACE_MS', 300), rateLimit: int(env, 'RATE_LIMIT', 60, 1),
    corsOrigins,
    logLevel, weightsDir: path.join(root, 'weights'), dataDir: path.join(root, 'data'),
    maxBody: 10_000, maxQuestion: 500, ...overrides,
  });
}
module.exports = { loadConfig };
