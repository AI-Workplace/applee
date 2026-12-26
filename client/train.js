'use strict';
// The training page: upload data, queue jobs, watch the loss fall. All text is inserted as text, never as HTML.
(() => {
  const API = (/** @type {any} */ (window).APPLEE_API || 'http://localhost:3000').replace(/\/$/, '');
  /** @type {(id: string) => any} */
  const $ = id => document.getElementById(id);
  const el = (tag, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
  const button = (label, fn) => { const b = el('button', label); b.onclick = () => fn().catch(show); return b; };
  const show = e => { $('notice').textContent = e.message; $('notice').hidden = false; };
  const clear = () => { $('notice').hidden = true; };

  const savedKey = () => { try { return localStorage.getItem('applee.key'); } catch { return null; } };
  let key = savedKey(); // falls back to memory if the browser blocks storage
  /** @returns {Record<string, string>} */
  const auth = () => (key ? { Authorization: 'Bearer ' + key } : {});

  async function call(route, body) {
    let res;
    try { res = await fetch(API + route, body === undefined ? { headers: auth() } : { method: 'POST', headers: auth(), body: JSON.stringify(body) }); } catch { throw new Error('Cannot reach the server. Start it with: npm run dev'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message || 'Something went wrong.');
    return data;
  }

  /* ---------- datasets and jobs ---------- */
  let watching = null, stream = null, points = [], drawnJobs = '', registry = [];

  async function refresh() {
    const [me, datasets, jobs, models] = await Promise.all([call('/v1/me'), call('/v1/datasets'), call('/v1/jobs'), call('/v1/registry')]);
    $('who').textContent = me.keyUsed ? `· signed in as ${me.user}` : '· not needed yet';
    const state = JSON.stringify([datasets, jobs, models]);
    if (state === drawnJobs) return; // nothing changed, so leave the buttons alone
    drawnJobs = state; registry = models;
    drawModels();
    $('datasets').replaceChildren(...(datasets.length ? datasets.map(d => {
      const row = el('div', '', 'row');
      row.append(el('div', `${d.name} · version ${d.latest.version} · ${d.latest.items} answers`), button('Train', async () => {
        clear();
        const job = await call('/v1/jobs', { dataset: d.name, epochs: Number($('epochs').value) });
        watch(job); await refresh();
      }));
      return row;
    }) : [el('p', 'Nothing uploaded yet.', 'soft')]));
    $('jobs').replaceChildren(...(jobs.length ? jobs.map(j => {
      const row = el('div', '', 'row'), info = el('div'), actions = el('div', '', 'actions');
      const extra = j.status === 'succeeded' ? ` · version ${j.result.modelVersion ?? 1} · best self-check ${j.result.selfCheck}%` : j.error ? ` · ${j.error}` : '';
      info.append(el('div', `${j.dataset} v${j.version} · ${j.status}${j.attempts > 1 ? ` · attempt ${j.attempts}` : ''}${extra}`), el('div', new Date(j.createdAt).toLocaleString(), 'soft'));
      actions.append(button('Show curve', async () => watch(j)));
      if (j.status === 'queued' || j.status === 'running') actions.append(button('Cancel', async () => { clear(); await call(`/v1/jobs/${j.id}/cancel`, {}); await refresh(); }));
      if (j.status === 'failed' || j.status === 'cancelled') actions.append(button('Retry', async () => { clear(); watch(await call(`/v1/jobs/${j.id}/retry`, {})); await refresh(); }));
      row.append(info, actions);
      return row;
    }) : [el('p', 'No jobs yet.', 'soft')]));
  }

  /* ---------- the live loss curve ---------- */
  let W = 640, pointerAt = null; // W follows the chart's width on screen, so text stays readable on a phone
  const H = 260, LEFT = 44, RIGHT = 12, TOP = 10, BOTTOM = 34;
  const svg = (tag, attrs, text) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (text !== undefined) e.textContent = text;
    return e;
  };
  let scale = null;

  function draw() {
    const chart = $('chart');
    chart.replaceChildren();
    W = Math.max(260, Math.round(chart.getBoundingClientRect().width) || 640);
    chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (!points.length) { scale = null; $('readout').textContent = 'Waiting for the first epoch…'; $('table').replaceChildren(); return; }
    const last = points[points.length - 1], checked = [...points].reverse().find(p => p.selfCheck !== null);
    const top = Math.max(...points.map(p => p.loss)) || 1, epochs = last.epochs;
    const x = e => LEFT + (W - LEFT - RIGHT) * (epochs > 1 ? (e - 1) / (epochs - 1) : 0);
    const y = v => TOP + (H - TOP - BOTTOM) * (1 - v / top);
    scale = { x, y, epochs };
    for (const f of [0, 0.5, 1]) chart.append(svg('line', { class: 'grid', x1: LEFT, x2: W - RIGHT, y1: y(top * f), y2: y(top * f) }), svg('text', { x: LEFT - 6, y: y(top * f) + 4, 'text-anchor': 'end' }, (top * f).toFixed(2)));
    chart.append(svg('text', { x: LEFT, y: H - 18 }, '1'), svg('text', { x: W - RIGHT, y: H - 18, 'text-anchor': 'end' }, String(epochs)), svg('text', { x: (LEFT + W - RIGHT) / 2, y: H - 4, 'text-anchor': 'middle' }, 'epoch'));
    chart.append(svg('polyline', { class: 'line', points: points.map(p => `${x(p.epoch)},${y(p.loss)}`).join(' ') }), svg('circle', { class: 'dot', cx: x(last.epoch), cy: y(last.loss), r: 4 }));
    $('readout').textContent = `Epoch ${last.epoch} of ${epochs} · loss ${last.loss.toFixed(4)}${checked ? ` · self-check ${checked.selfCheck}%` : ''}`;
    const table = el('table'), step = Math.max(1, Math.floor(points.length / 20));
    const rows = points.filter((p, i) => i % step === 0 || i === points.length - 1);
    for (const cells of [['Epoch', 'Loss'], ...rows.map(p => [String(p.epoch), p.loss.toFixed(4)])]) { const tr = el('tr'); tr.append(...cells.map(c => el('td', c))); table.append(tr); }
    $('table').replaceChildren(table);
    hover();
  }

  // pointing at the chart shows the value of the nearest epoch, and keeps showing it while new points arrive
  function hover() {
    $('chart').querySelector('.hover')?.remove();
    if (!scale || pointerAt === null) return;
    const box = $('chart').getBoundingClientRect(), px = (pointerAt - box.left) * W / box.width;
    const p = points.reduce((a, b) => (Math.abs(scale.x(b.epoch) - px) < Math.abs(scale.x(a.epoch) - px) ? b : a));
    const g = svg('g', { class: 'hover' });
    g.append(svg('line', { class: 'cross', x1: scale.x(p.epoch), x2: scale.x(p.epoch), y1: TOP, y2: H - BOTTOM }), svg('circle', { class: 'dot', cx: scale.x(p.epoch), cy: scale.y(p.loss), r: 4 }),
      svg('text', { x: scale.x(p.epoch) + (px > W / 2 ? -8 : 8), y: TOP + 12, 'text-anchor': px > W / 2 ? 'end' : 'start' }, `epoch ${p.epoch}: ${p.loss.toFixed(4)}`));
    $('chart').append(g);
  }
  $('chart').addEventListener('pointermove', e => { pointerAt = e.clientX; hover(); });
  $('chart').addEventListener('pointerleave', () => { pointerAt = null; hover(); });
  window.addEventListener('resize', () => { if (points.length) draw(); });

  // The browser's EventSource cannot send a key, so the event stream is read with fetch.
  async function watch(job) {
    if (watching === job.id) return;
    stream?.abort();
    const mine = stream = new AbortController();
    watching = job.id; points = [];
    $('curve').hidden = false; $('curveTitle').textContent = `Training loss: ${job.dataset} v${job.version}`; draw();
    let finished = false;
    try {
      const res = await fetch(`${API}/v1/jobs/${job.id}/events`, { headers: auth(), signal: mine.signal });
      if (!res.ok) throw new Error((await res.json()).error.message);
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        for (let i; (i = buf.indexOf('\n\n')) >= 0;) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const event = /^event: (\w+)/m.exec(block)?.[1], data = JSON.parse(/^data: (.*)$/m.exec(block)[1]);
          if (event === 'progress') { points.push(...data); draw(); }
          if (event === 'reset') { points = []; draw(); }
          if (event === 'job') { finished = ['succeeded', 'failed', 'cancelled'].includes(data.status); refresh().catch(show); }
        }
      }
    } catch { /* aborted or the server went away */ }
    if (stream !== mine) return; // another job is being watched now
    watching = null;
    if (!finished) setTimeout(() => { if (stream === mine) watch(job); }, 2000); // reconnect; the server replays everything
  }

  /* ---------- model versions ---------- */
  function showKey(name, apiKey) {
    const box = $('newkey');
    box.replaceChildren(el('div', `New key for ${name}. It is shown only now.`), el('pre', apiKey),
      el('div', 'Try it:', 'soft'), el('pre', `curl "${API}/v1/chat?stream=0" -H "Authorization: Bearer ${apiKey}" -d '{"message":"hello"}'`));
    box.hidden = false;
  }

  function drawModels() {
    $('models').replaceChildren(...(registry.length ? registry.map(m => {
      const group = el('div'), head = el('div', '', 'row');
      const actions = el('div', '', 'actions');
      if (m.history.length > 1) actions.append(button('Roll back', async () => { clear(); await call(`/v1/registry/${m.name}/rollback`, {}); await refresh(); }));
      actions.append(button('New key', async () => { clear(); showKey(m.name, (await call(`/v1/registry/${m.name}/keys`, {})).apiKey); await drawKeys(m.name, keys); }),
        button('Keys', () => drawKeys(m.name, keys)));
      head.append(el('strong', m.name), actions);
      const keys = el('div');
      group.append(head, ...[...m.versions].reverse().map(v => {
        const row = el('div', '', 'row');
        const label = el('div', `v${v.version} · data v${v.datasetVersion} · self-check ${v.selfCheck}% · ${v.items} answers`);
        if (v.version === m.deployed) label.append(el('span', ' · live', 'live'));
        row.append(label);
        if (v.version !== m.deployed) row.append(button('Deploy', async () => {
          clear();
          const d = await call(`/v1/registry/${m.name}/deploy`, { version: v.version });
          if (d.apiKey) showKey(m.name, d.apiKey);
          await refresh();
        }));
        return row;
      }), keys);
      return group;
    }) : [el('p', 'No models yet.', 'soft')]));

    const comparable = registry.filter(m => m.versions.length > 1), chosen = $('cmpModel').value;
    $('compare').hidden = !comparable.length;
    $('cmpModel').replaceChildren(...comparable.map(m => new Option(m.name, m.name)));
    if (comparable.some(m => m.name === chosen)) $('cmpModel').value = chosen;
    fillVersions();
  }

  async function drawKeys(name, box) {
    const { keys } = await call(`/v1/registry/${name}`);
    const active = keys.filter(k => !k.revokedAt);
    box.replaceChildren(...(active.length ? active.map(k => {
      const row = el('div', '', 'row');
      row.append(el('div', `key ${k.id} · made ${new Date(k.createdAt).toLocaleString()}`, 'soft'), button('Revoke', async () => { await call(`/v1/keys/${k.id}/revoke`, {}); await drawKeys(name, box); }));
      return row;
    }) : [el('p', 'No active keys.', 'soft')]));
  }

  function fillVersions() {
    const m = registry.find(x => x.name === $('cmpModel').value);
    if (!m) return;
    const versions = m.versions.map(v => v.version);
    for (const [id, preferred] of [['cmpA', m.deployed], ['cmpB', versions[versions.length - 1]]]) {
      const before = Number($(id).value);
      $(id).replaceChildren(...versions.map(v => new Option('v' + v, String(v))));
      $(id).value = String(versions.includes(before) ? before : preferred);
    }
  }
  $('cmpModel').onchange = fillVersions;
  $('compare').onsubmit = async e => {
    e.preventDefault(); clear();
    try {
      const a = Number($('cmpA').value), b = Number($('cmpB').value);
      const r = await call(`/v1/registry/${$('cmpModel').value}/compare`, { a, b, questions: $('cmpQuestions').value });
      const table = rows => { const t = el('table'); rows.forEach((cells, i) => { const tr = el('tr'); tr.append(...cells.map(c => el(i ? 'td' : 'th', String(c)))); t.append(tr); }); const wrap = el('div', '', 'scroll'); wrap.append(t); return wrap; };
      $('cmpResult').replaceChildren(
        el('p', `${r.questions} ${r.questions === 1 ? 'question' : 'questions'} ${r.source === 'yours' ? 'that you gave' : 'from the training data, so this does not show how either handles new wording'}.`, 'soft'),
        table([['', `v${a}`, `v${b}`], ...['right', 'wrong', 'refused'].map(k => [k, r.a[k], r.b[k]])]),
        el('p', `${r.differing} ${r.differing === 1 ? 'answer differs' : 'answers differ'}${r.differing > r.differences.length ? `, showing ${r.differences.length}` : ''}.`),
        ...(r.differing ? [table([['question', `v${a}`, `v${b}`], ...r.differences.map(d => [d.question, d.a ?? '(refused)', d.b ?? '(refused)'])])] : []));
    } catch (err) { show(err); }
  };

  /* ---------- the key ---------- */
  const useKey = value => {
    key = value;
    try { if (value) localStorage.setItem('applee.key', value); else localStorage.removeItem('applee.key'); } catch { /* kept in memory only */ }
    stream?.abort(); stream = null; watching = null; drawnJobs = ''; registry = [];
    $('curve').hidden = true; $('newkey').hidden = true; $('cmpResult').replaceChildren(); $('datasets').replaceChildren(); $('jobs').replaceChildren(); $('models').replaceChildren();
    clear(); refresh().catch(e => { $('account').open = true; show(e); });
  };
  $('keyform').onsubmit = e => { e.preventDefault(); const v = $('key').value.trim(); $('key').value = ''; if (v) useKey(v); };
  $('forget').onclick = () => useKey(null);

  /* ---------- upload ---------- */
  $('file').onchange = async () => {
    const f = $('file').files[0];
    if (!f) return;
    $('text').value = await f.text();
    if (!$('name').value) $('name').value = f.name.replace(/\.[^.]*$/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+/, '').slice(0, 40);
  };
  $('upload').onsubmit = async e => {
    e.preventDefault(); clear();
    try { await call('/v1/datasets', { name: $('name').value, text: $('text').value }); $('text').value = ''; $('file').value = ''; await refresh(); } catch (err) { show(err); }
  };

  refresh().catch(e => { $('account').open = true; show(e); });
  setInterval(() => refresh().catch(() => {}), 3000);
})();
