'use strict';
// A tiny metrics registry that prints the Prometheus text format (GET /metrics).
function createMetrics() {
  const families = [];
  const esc = v => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
  const key = labels => Object.entries(labels).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}="${esc(v)}"`).join(',');
  const wrap = (name, k, extra = '') => { const l = [k, extra].filter(Boolean).join(','); return l ? `${name}{${l}}` : name; };

  function counter(name, help) {
    const vals = new Map();
    families.push({ name, help, type: 'counter', lines: () => [...vals].map(([k, v]) => `${wrap(name, k)} ${v}`) });
    return { inc(labels = {}, n = 1) { const k = key(labels); vals.set(k, (vals.get(k) || 0) + n); } };
  }
  function histogram(name, help, buckets) {
    const data = new Map();
    families.push({ name, help, type: 'histogram', lines: () => [...data].flatMap(([k, d]) => [
      ...buckets.map((b, i) => `${wrap(name + '_bucket', k, `le="${b}"`)} ${d.counts[i]}`),
      `${wrap(name + '_bucket', k, 'le="+Inf"')} ${d.n}`, `${wrap(name + '_sum', k)} ${d.sum}`, `${wrap(name + '_count', k)} ${d.n}`]) });
    return { observe(value, labels = {}) {
      const k = key(labels), d = data.get(k) || { counts: buckets.map(() => 0), sum: 0, n: 0 };
      buckets.forEach((b, i) => { if (value <= b) d.counts[i]++; }); d.sum += value; d.n++; data.set(k, d);
    } };
  }
  return { counter, histogram, render: () => families.map(f => `# HELP ${f.name} ${f.help}\n# TYPE ${f.name} ${f.type}\n${f.lines().join('\n')}`.trimEnd()).join('\n') + '\n' };
}
module.exports = { createMetrics };
