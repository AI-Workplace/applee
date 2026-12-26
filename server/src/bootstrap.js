'use strict';
// The composition root: the one place where the parts are created and connected.
const fs = require('fs'), path = require('path');
const { loadConfig } = require('./config');
const { createLogger } = require('./infra/logger');
const { createMetrics } = require('./infra/metrics');
const { RateLimiter } = require('./infra/rateLimiter');
const { ModelStore } = require('./infra/modelStore');
const { FeedbackStore } = require('./infra/feedbackStore');
const { Accounts } = require('./infra/accounts');
const { JobQueue } = require('./infra/jobQueue');
const { createLlm } = require('./infra/llmClient');
const { createApp } = require('./http/app');

function build(overrides = {}, env = process.env) {
  const config = loadConfig(env, overrides);
  const logger = createLogger({ level: config.logLevel }), metrics = createMetrics();
  // users, keys, and everything uploaded or trained from the browser live under data/platform
  const platformDir = path.join(config.dataDir, 'platform');
  const accounts = new Accounts(platformDir);
  const store = new ModelStore(config.weightsDir, { logger, metrics });
  const queue = new JobQueue({ dir: path.join(platformDir, 'jobs'), accounts, workerPath: path.join(__dirname, 'worker.js'), logger, metrics });
  // names of built-in models, trained or not yet
  const reserved = name => store.builtin(name) || fs.existsSync(path.join(config.dataDir, name + '.txt'));
  const feedback = new FeedbackStore(path.join(config.dataDir, 'feedback'));
  const limiter = new RateLimiter({ limit: config.rateLimit });
  const llm = createLlm({ url: config.llmUrl, timeoutMs: config.llmTimeoutMs });
  return { config, logger, metrics, store, feedback, limiter, accounts, queue, server: createApp({ config, store, feedback, logger, metrics, limiter, accounts, queue, reserved, llm }) };
}
module.exports = { build };
