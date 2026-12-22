'use strict';
const API = (window.APPLEE_API || 'http://localhost:3000').replace(/\/$/, '');
const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- small helpers ---------- */
const ICON = {
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  up: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  retry: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  send: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>' };
function icon(name, flip) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'i'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = ICON[name]; if (flip) s.style.transform = 'rotate(180deg)'; return s; }
function el(tag, text = '', cls = '') { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; }
function logo(cls) { const i = document.createElement('img'); i.src = 'logo.png'; i.alt = ''; i.className = cls; return i; }
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
function ago(iso) { const m = Math.round((Date.now() - new Date(iso)) / 60000); return !iso ? '' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; }
let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3500); }

// **bold**, `code` and "- " lists, built from text nodes so nothing can inject HTML
function inline(node, s) {
  s.split(/(\*\*[^*]+\*\*|`[^`]+`)/).forEach(p => {
    if (/^\*\*.+\*\*$/.test(p)) node.append(el('strong', p.slice(2, -2)));
    else if (/^`.+`$/.test(p)) node.append(el('code', p.slice(1, -1)));
    else if (p) node.append(p);
  });
  return node;
}
function fmt(text) {
  const frag = document.createDocumentFragment(); let list = null;
  for (const line of text.split('\n')) {
    const li = /^\s*[-*]\s+(.*)/.exec(line);
    if (li) { if (!list) { list = el('ul', '', 'list-disc pl-6 my-1'); frag.append(list); } list.append(inline(el('li'), li[1])); continue; }
    list = null; frag.append(inline(el('div', '', line.trim() ? '' : 'h-3'), line));
  }
  return frag;
}

/* ---------- state ---------- */
let chats = store.get('applee.chats', null) ?? store.get('chats', []);
let current = null, models = [], chosen = localStorage.getItem('applee.model') || localStorage.getItem('model');
let busy = false, abort = null, online = false, shown = null, filter = '';
const save = () => store.set('applee.chats', chats);

/* ---------- server connection ---------- */
async function loadModels() {
  try { models = await (await fetch(API + '/models')).json(); } catch { models = []; }
  if (!models.some(m => m.name === chosen)) chosen = models[0]?.name || null;
  const cur = models.find(m => m.name === chosen);
  $('pick').replaceChildren(chosen || 'No trained model', el('span', cur ? ` ${cur.items} items ▾` : ' ▾', 'ml-1 opacity-70'));
  $('menu').replaceChildren(...(models.length ? models.map(m => {
    const b = el('button', '', 'block w-full text-left px-3 py-2 rounded-lg hv' + (m.name === chosen ? ' font-semibold' : '')); b.setAttribute('role', 'menuitem');
    b.append(el('div', m.name), el('div', `${m.items} items · ${m.words} words${m.recall != null ? ` · ${m.recall}% self-check` : ''}${m.trainedAt ? ` · trained ${ago(m.trainedAt)}` : ''}`, 'text-xs soft font-normal'));
    b.onclick = () => { chosen = m.name; localStorage.setItem('applee.model', chosen); $('menu').classList.add('hidden'); loadModels(); };
    return b;
  }) : [el('div', 'Run npm run train to create weights.', 'p-2 text-sm soft')]));
  renderChips();
}
async function ping() {
  let ok = false, count = 0;
  try { const r = await fetch(API + '/health', { signal: AbortSignal.timeout(3000) }); ok = r.ok; count = (await r.json()).models; } catch {}
  if (ok && (!online || count !== models.length)) await loadModels();
  online = ok;
  $('dot').style.background = ok ? '#3a9a5b' : '#c8372d';
  $('status').textContent = ok ? `Online · ${count} ${count === 1 ? 'model' : 'models'}` : 'Server offline';
}

/* ---------- drawing ---------- */
function renderChips() {
  const ex = current ? [] : (models.find(m => m.name === chosen)?.examples || []);
  $('chips').replaceChildren(...ex.map(t => { const b = el('button', t, 'chip'); b.onclick = () => { $('input').value = t; $('input').dispatchEvent(new Event('input')); $('input').focus(); }; return b; }));
}

function view(m, chat) {
  const row = el('div', '', 'rise max-w-[740px] mx-auto px-4 mb-7 flex ' + (m.me ? 'justify-end' : 'flex-col'));
  if (m.me) { const b = el('div', m.text, 'rounded-2xl px-4 py-2.5 whitespace-pre-wrap break-words max-w-[80%]'); b.style.background = 'var(--bubble)'; row.append(b); return row; }
  if (m.pending) {
    const s = el('div', '', 'flex items-center gap-2 soft'); s.append(logo('spark w-6 h-6'), el('span', m.status || 'Thinking…', 'shimmer')); row.append(s);
  } else if (m.steps?.length) {
    const t = el('button', `Thought for ${m.secs || 1}s ${m.open ? '⌃' : '⌄'}`, 'text-sm soft text-left mb-2 self-start'); t.setAttribute('aria-expanded', !!m.open);
    t.onclick = () => { m.open = !m.open; save(); render(true); }; row.append(t);
    if (m.open) { const u = el('ul', '', 'text-sm soft pl-4 mb-3 space-y-1.5 border-l-2'); u.style.borderColor = 'var(--line)'; m.steps.forEach(x => u.append(el('li', x))); row.append(u); }
  }
  if (m.text) { const t = el('div', '', 'serif text-[17px] leading-7 break-words'); t.append(fmt(m.text)); if (m.error) t.style.color = 'var(--accent)'; row.append(t); }
  if (!m.pending && !m.streaming) {
    const a = el('div', '', 'flex items-center gap-1 soft mt-3');
    const mk = (n, label, fn, flip) => { const b = el('button', '', 'p-2 rounded-lg hv'); b.ariaLabel = label; b.title = label; b.append(icon(n, flip)); b.onclick = () => fn(b); return b; };
    a.append(mk('copy', 'Copy', b => navigator.clipboard.writeText(m.text).then(() => { b.style.color = 'var(--accent)'; toast('Copied'); })),
      mk('up', 'Good answer', b => { b.style.color = 'var(--accent)'; toast('Thanks for the feedback'); }),
      mk('up', 'Bad answer', b => { b.style.color = 'var(--accent)'; toast('Thanks for the feedback'); }, true),
      mk('retry', 'Retry', () => { if (busy) return; const i = chat.messages.indexOf(m); chat.messages.splice(i); ask(chat, chat.messages[i - 1].text); }));
    if (m.confidence) a.append(el('span', m.confidence + '% match', 'ml-3 text-xs'));
    a.append(logo('ml-auto w-5 h-5')); row.append(a);
  }
  return row;
}

function render(keep) {
  const open = !!current, box = $('messages'), pos = box.scrollTop, near = box.scrollHeight - pos - box.clientHeight < 120;
  ['hello', 'pill'].forEach(i => $(i).classList.toggle('hidden', open));
  $('title').classList.toggle('hidden', !open); $('title').textContent = current?.title || '';
  document.title = open ? `${current.title} · Applee` : 'Applee';
  $('msgwrap').classList.toggle('hidden', !open); $('note').classList.toggle('hidden', !open);
  $('stage').classList.toggle('justify-center', !open); $('stage').classList.toggle('pb-32', !open); $('stage').classList.toggle('pb-3', open);
  box.replaceChildren(...(current?.messages || []).map(m => view(m, current)));
  box.scrollTop = (shown !== current || (!keep && near)) ? box.scrollHeight : pos; shown = current;
  renderChips(); renderHistory();
}

function renderHistory() {
  const list = chats.filter(c => c.title.toLowerCase().includes(filter));
  $('history').replaceChildren(...(list.length ? list.map(c => {
    const r = el('div', '', 'group flex items-center rounded-lg hv' + (c === current ? ' font-medium' : '')); if (c === current) r.style.background = 'var(--hover)';
    const b = el('button', c.title, 'flex-1 text-left truncate px-3 py-2'); b.title = 'Double-click to rename';
    b.onclick = () => { current = c; if (innerWidth < 768) setSide(false); render(); };
    b.ondblclick = () => rename(c, b);
    const d = el('button', '×', 'px-3 soft opacity-0 group-hover:opacity-100 focus:opacity-100'); d.ariaLabel = 'Delete chat';
    d.onclick = () => { chats = chats.filter(x => x !== c); if (current === c) current = null; save(); render(); };
    r.append(b, d); return r;
  }) : [el('div', filter ? 'No chats match' : 'No chats yet', 'px-3 py-2 text-xs soft')]));
}
function rename(c, node) {
  const i = el('input', '', 'flex-1 min-w-0 px-3 py-2 bg-transparent'); i.value = c.title; node.replaceWith(i); i.focus(); i.select();
  const done = ok => { if (ok && i.value.trim()) { c.title = i.value.trim().slice(0, 60); save(); } render(); };
  i.onkeydown = e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); }; i.onblur = () => done(true);
}

/* ---------- asking ---------- */
function setBusy(b) {
  busy = b; $('send').replaceChildren(icon(b ? 'stop' : 'send')); $('send').ariaLabel = b ? 'Stop' : 'Send';
  $('send').disabled = !b && !$('input').value.trim(); $('send').style.opacity = $('send').disabled ? .4 : 1;
}

async function ask(chat, q) {
  setBusy(true);
  const m = { pending: true, status: 'Thinking…', steps: [], text: '' };
  chat.messages.push(m); render();
  const t0 = Date.now(); abort = new AbortController();
  try {
    const res = await fetch(API + '/chat', { method: 'POST', body: JSON.stringify({ message: q, model: chosen }), signal: abort.signal });
    if (!res.ok) { m.error = true; m.text = (await res.json().catch(() => ({}))).error || 'Something went wrong.'; }
    else {
      const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) { // each server event arrives as it happens
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /^event: (\w+)/m.exec(block)?.[1], data = JSON.parse(/^data: (.*)$/m.exec(block)[1]);
          if (ev === 'step') { m.steps.push(data); m.status = data; }
          else if (ev === 'token') { m.pending = false; m.streaming = true; m.text += data; }
          else if (ev === 'done') m.confidence = data.confidence;
          render(true);
        }
      }
    }
  } catch (e) {
    if (e.name === 'AbortError') m.text = m.text || '(stopped)';
    else { m.error = true; m.text = m.text || 'Cannot reach the server. Check that it is running (npm run server).'; ping(); }
  }
  m.pending = false; m.streaming = false; m.secs = Math.max(1, Math.round((Date.now() - t0) / 1000));
  abort = null; save(); setBusy(false); render();
}

function send() {
  if (busy) { abort?.abort(); return; }
  const q = $('input').value.trim();
  if (!q) return;
  if (!current) { current = { title: q.slice(0, 40), messages: [] }; chats.unshift(current); }
  current.messages.push({ me: true, text: q }); $('input').value = ''; $('input').style.height = '';
  ask(current, q);
}

/* ---------- wiring ---------- */
const setSide = open => { $('side').classList.toggle('hidden', !open); $('side').classList.toggle('flex', open); $('backdrop').classList.toggle('hidden', !open); };
const newChat = () => { current = null; render(); $('input').focus(); };
$('send').onclick = send;
$('input').oninput = () => { const t = $('input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 200) + 'px'; setBusy(busy); };
$('input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
$('toggle').onclick = () => setSide($('side').classList.contains('hidden'));
$('backdrop').onclick = () => setSide(false);
$('newChat').onclick = newChat;
$('search').oninput = e => { filter = e.target.value.trim().toLowerCase(); renderHistory(); };
$('pick').onclick = () => $('menu').classList.toggle('hidden');
$('retrain').onclick = () => toast('Run npm run train in your terminal. The chat updates by itself.');
$('down').onclick = () => { $('messages').scrollTop = $('messages').scrollHeight; };
$('messages').onscroll = () => { const b = $('messages'); $('down').hidden = b.scrollHeight - b.scrollTop - b.clientHeight < 200; };
document.addEventListener('click', e => { if (!$('menu').contains(e.target) && !$('pick').contains(e.target)) $('menu').classList.add('hidden'); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('menu').classList.add('hidden'); if (busy) abort?.abort(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); newChat(); }
  if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); $('input').focus(); }
});

const hr = new Date().getHours();
$('hello').replaceChildren(logo('mr-3 w-11 h-11 md:w-12 md:h-12 shrink-0'), `Good ${hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'}, Arijit`);
setBusy(false); render(); ping(); setInterval(ping, 10000);
