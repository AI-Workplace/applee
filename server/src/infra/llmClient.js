'use strict';
// Talks to the optional language model service (llm/serve.py). Without LLM_URL nothing here is used.
const LLM_NAME = 'llm-finetuned';

/** @param {{ url: string, timeoutMs: number }} opts */
function createLlm({ url, timeoutMs }) {
  if (!url) return null;
  const base = url.replace(/\/$/, '');
  let cached = null, checkedAt = 0;

  /** The service's description of itself, or null while it is not running. Asked at most every few seconds. */
  async function info() {
    if (Date.now() - checkedAt < 3000) return cached;
    checkedAt = Date.now();
    try {
      const res = await fetch(base + '/health', { signal: AbortSignal.timeout(1000) });
      cached = res.ok ? await res.json() : null;
    } catch { cached = null; }
    return cached;
  }

  /** @returns {Promise<{ text: string } | { error: 'busy' | 'unavailable' }>} */
  async function generate(question) {
    try {
      const res = await fetch(base + '/generate', { method: 'POST', body: JSON.stringify({ message: question }), signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 503) return { error: 'busy' };
      const body = res.ok ? await res.json() : null;
      return typeof body?.text === 'string' ? { text: body.text } : { error: 'unavailable' };
    } catch { checkedAt = 0; return { error: 'unavailable' }; }
  }
  return { info, generate };
}
module.exports = { createLlm, LLM_NAME };
