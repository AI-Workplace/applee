'use strict';
const API = (/** @type {any} */ (window).APPLEE_API || 'http://localhost:3000').replace(/\/$/, '');
/** @type {(id: string) => any} */
const $ = id => document.getElementById(id);

// The API key, if one was saved on the training page. It is sent with every request.
const auth = () => { let k = null; try { k = localStorage.getItem('applee.key'); } catch { /* storage blocked */ } return k ? { Authorization: 'Bearer ' + k } : {}; };

/* ---------- small helpers ---------- */
const ICON = {
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  up: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  retry: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  send: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  chevR: '<path d="m9 6 6 6-6 6"/>', chevD: '<path d="m6 9 6 6 6-6"/>', check: '<path d="M20 6 9 17l-5-5"/>',
  down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>' };
// RxCross2 from react-icons/rx (Radix Icons, MIT licence), copied as plain SVG because this page has no React
const SOLID = { cross: ['0 0 15 15', 'M10.9688 3.21871C11.1933 2.99416 11.5567 2.99416 11.7813 3.21871C12.0056 3.44328 12.0057 3.80673 11.7813 4.03121L8.31251 7.49996L11.7813 10.9687L11.8555 11.0586C12.0026 11.2817 11.9777 11.5848 11.7813 11.7812C11.5849 11.9776 11.2818 12.0026 11.0586 11.8554L10.9688 11.7812L7.50001 8.31246L4.03126 11.7812C3.80677 12.0057 3.44332 12.0056 3.21876 11.7812C2.99421 11.5567 2.99421 11.1933 3.21876 10.9687L6.68751 7.49996L3.21876 4.03121L3.14454 3.94137C2.99723 3.71819 3.0223 3.41517 3.21876 3.21871C3.41522 3.02225 3.71823 2.99719 3.94141 3.14449L4.03126 3.21871L7.50001 6.68746L10.9688 3.21871Z'] };
/** @param {string} name @param {{ flip?: boolean, size?: number, cls?: string }} [opts] */
function icon(name, opts = {}) {
  const { flip, size, cls } = opts;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), solid = SOLID[name];
  s.setAttribute('class', 'i' + (solid ? ' solid' : '') + (cls ? ' ' + cls : '')); s.setAttribute('viewBox', solid ? solid[0] : '0 0 24 24');
  s.innerHTML = solid ? `<path d="${solid[1]}" fill="currentColor"/>` : ICON[name];
  if (flip) s.style.transform = 'rotate(180deg)';
  if (size) { s.style.width = s.style.height = size + 'px'; }
  return s;
}
function el(tag, text = '', cls = '') { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; }
function logo(cls) { const i = document.createElement('img'); i.src = 'logo.png'; i.alt = ''; i.className = cls; return i; }
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked: carry on without saving */ } } };
function ago(iso) { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return !iso ? '' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; }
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
let busy = false, abort = null, online = false, filter = '';
const rows = new Map(), dirty = new Set(); let drawn = null; // message -> its row on screen, messages to redraw, chat on screen
const save = () => store.set('applee.chats', chats);

/* ---------- server connection ---------- */
async function loadModels() {
  try { models = await (await fetch(API + '/v1/models', { headers: auth() })).json(); } catch { models = []; }
  if (!Array.isArray(models)) models = [];
  if (!models.some(m => m.name === chosen)) chosen = models[0]?.name || null;
  const cur = models.find(m => m.name === chosen);
  $('pick').replaceChildren(el('span', chosen || 'No trained model', 'font-medium', ), ...(cur ? [el('span', cur.generated ? 'generated text' : `${cur.items} items`, 'opacity-70')] : []), icon('chevD', { size: 16 }));
  $('menu').replaceChildren(el('div', 'Models', 'px-3 pt-1.5 pb-1 text-xs soft'), ...(models.length ? models.map(m => {
    const b = el('button', '', 'flex items-start gap-3 w-full text-left px-3 py-2 rounded-lg hv'); b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', m.name === chosen);
    const t = el('div', '', 'flex-1 min-w-0'); t.append(el('div', m.name, 'text-sm font-medium'),
      el('div', m.generated ? 'Language model. Writes new text and can be wrong.' : `${m.items} items · ${m.words} words${typeof m.recall === 'number' ? ` · ${m.recall}% self-check` : ''}`, 'text-xs soft'), m.trainedAt ? el('div', `Trained ${ago(m.trainedAt)}`, 'text-xs soft') : '');
    b.append(t, m.name === chosen ? icon('check', { cls: 'mt-0.5', size: 16 }) : el('span', '', 'w-4'));
    b.onclick = () => { chosen = m.name; localStorage.setItem('applee.model', chosen); $('menu').classList.add('hidden'); loadModels(); };
    return b;
  }) : [el('div', 'Run npm run train to create weights.', 'p-2 text-sm soft')]));
  $('footNote').textContent = cur?.generated ? 'This model writes new text and can make things up. Double-check its answers.' : 'Applee only knows what you trained it on. Double-check its answers.';
  renderChips();
}
async function ping() {
  let ok = false, count = 0, denied = false;
  try { const r = await fetch(API + '/v1/models', { headers: auth(), signal: AbortSignal.timeout(3000) }); ok = r.ok; denied = r.status === 401; if (ok) count = (await r.json()).length; } catch { /* server not reachable */ }
  if (ok && (!online || count !== models.length)) await loadModels();
  online = ok;
  $('dot').style.background = ok ? '#3a9a5b' : '#c8372d';
  $('status').textContent = ok ? `Online · ${count} ${count === 1 ? 'model' : 'models'}` : denied ? 'API key not accepted' : 'Server offline';
}

/* ---------- messages: only the row that changed is redrawn ---------- */
function view(m, chat, animate) {
  const row = el('div', '', (animate ? 'rise ' : '') + 'max-w-[780px] mx-auto px-4 mb-7 flex ' + (m.me ? 'justify-end' : 'flex-col'));
  if (m.me) { const b = el('div', m.text, 'rounded-[14px] px-4 py-2.5 whitespace-pre-wrap break-words max-w-[80%] text-[16px]'); b.style.background = 'var(--bubble)'; row.append(b); return row; }

  const has = m.steps?.length > 0;
  if (m.pending || has) { // "Thought for 2s >" line, opens into a box with the steps
    const head = el('button', '', 'flex items-center gap-1.5 text-[15px] soft text-left self-start mb-2'); head.setAttribute('aria-expanded', !!m.open);
    if (m.pending) head.append(logo('spark w-5 h-5'), el('span', m.status || 'Thinking…', 'shimmer'));
    else head.append(el('span', `Thought for ${m.secs || 1}s`));
    if (has) head.append(icon('chevR', { size: 14, cls: 'chev' + (m.open ? ' open' : '') }));
    head.onclick = () => { if (!has) return; m.open = !m.open; save(); dirty.add(m); renderMessages(); };
    row.append(head);
    if (m.open && has) {
      const box = el('div', '', 'rounded-xl px-4 py-3 mb-4 text-[15px] soft space-y-2'); box.style.border = '1px solid var(--line)';
      box.append(el('div', m.pending ? 'Thinking' : `Thought for ${m.secs || 1}s`, 'text-[14px]'), ...m.steps.map(x => el('div', x)));
      row.append(box);
    }
  }
  if (m.text) { const t = el('div', '', 'serif text-[17px] leading-[1.7] break-words'); t.append(fmt(m.text)); if (m.error) t.style.color = 'var(--accent)'; row.append(t); }
  if (!m.pending && !m.streaming) {
    const a = el('div', '', 'flex items-center gap-1 soft mt-3');
    const mk = (n, label, fn, flip) => { const b = el('button', '', 'p-2 rounded-lg hv'); b.ariaLabel = label; b.title = label; b.append(icon(n, { flip })); b.onclick = () => fn(b); return b; };
    const up = mk('up', 'Good answer', () => rate(m, 'up')), down = mk('up', 'Bad answer', () => rate(m, 'down'), true);
    if (m.rating === 'up') up.style.color = 'var(--accent)'; if (m.rating === 'down') down.style.color = 'var(--accent)';
    // ratings are used to train the app's own models, so generated answers have none
    a.append(mk('copy', 'Copy', b => navigator.clipboard.writeText(m.text).then(() => { b.style.color = 'var(--accent)'; toast('Copied'); })), ...(m.generated ? [] : [up, down]),
      mk('retry', 'Retry', () => { if (busy) return; const i = chat.messages.indexOf(m); chat.messages.splice(i); renderMessages(); ask(chat, chat.messages[i - 1].text); }));
    if (m.confidence) a.append(el('span', m.confidence + '% match', 'ml-3 text-xs'));
    if (m.generated) a.append(el('span', 'Generated by a language model. It may be wrong.', 'ml-3 text-xs'));
    row.append(a);
  }
  return row;
}

function renderMessages() {
  const box = $('messages'), msgs = current?.messages || [], fresh = drawn !== current;
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
  if (fresh) { rows.clear(); box.replaceChildren(); }
  for (const [m, n] of rows) if (!msgs.includes(m)) { n.remove(); rows.delete(m); }
  for (const m of msgs) {
    const old = rows.get(m);
    if (!old) { const n = view(m, current, !fresh); rows.set(m, n); box.append(n); }
    else if (dirty.has(m)) { const n = view(m, current, false); old.replaceWith(n); rows.set(m, n); }
  }
  dirty.clear(); drawn = current;
  if (fresh || near) box.scrollTop = box.scrollHeight;
}
const touch = m => { dirty.add(m); renderMessages(); };

// thumbs up / down are sent to the server, and `npm run train -- --feedback` learns from the thumbs up
async function rate(m, rating) {
  if (m.rating === rating || !m.q) return;
  try {
    const res = await fetch(API + '/v1/feedback', { method: 'POST', headers: auth(), body: JSON.stringify({ model: m.model, question: m.q, answer: m.text, rating }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error?.message || 'failed');
    m.rating = rating; save(); touch(m); toast(rating === 'up' ? 'Thanks. Applee can learn from this at the next training run.' : 'Thanks for letting Applee know.');
  } catch (e) { toast('Could not save feedback: ' + e.message); }
}

/* ---------- the rest of the screen ---------- */
function renderChips() {
  const ex = current ? [] : (models.find(m => m.name === chosen)?.examples || []);
  $('chips').replaceChildren(...ex.map(t => { const b = el('button', t, 'chip'); b.onclick = () => { $('input').value = t; fit(); setBusy(busy); $('input').focus(); }; return b; }));
}

function render() {
  const open = !!current;
  $('header').classList.toggle('hidden', !open); $('title').textContent = current?.title || '';
  ['hello', 'pill'].forEach(i => $(i).classList.toggle('hidden', open));
  $('messages').classList.toggle('hidden', !open); $('foot').classList.toggle('hidden', !open); $('foot').classList.toggle('flex', open);
  $('main').classList.toggle('justify-center', !open); $('main').classList.toggle('pb-28', !open);
  $('composer').className = 'card relative ' + (open ? 'chat' : 'home');
  $('input').placeholder = open ? 'Write a message…' : 'How can I help you today?';
  $(open ? 'slotChat' : 'slotHome').append($('pickWrap'));
  $('menu').className = 'hidden absolute right-0 w-80 card rounded-xl p-1.5 z-20 ' + (open ? 'bottom-full mb-2' : 'top-full mt-2');
  document.title = open ? `${current.title} · Applee` : 'Applee';
  renderMessages(); renderChips(); renderHistory(); fit();
}

function renderHistory() {
  const list = chats.filter(c => c.title.toLowerCase().includes(filter));
  $('history').replaceChildren(...(list.length ? list.map(c => {
    const r = el('div', '', 'group flex items-center rounded-lg hv' + (c === current ? ' font-medium' : '')); if (c === current) r.style.background = 'var(--hover)';
    const b = el('button', c.title, 'flex-1 text-left truncate px-3 py-2'); b.title = 'Double-click to rename';
    b.onclick = () => { current = c; if (innerWidth < 768) setSide(false); render(); };
    b.ondblclick = () => rename(c, b);
    const d = el('button', '', 'px-3 py-2 soft opacity-0 group-hover:opacity-100 focus:opacity-100'); d.ariaLabel = 'Delete chat'; d.title = 'Delete chat'; d.append(icon('cross', { size: 16 }));
    d.onclick = () => removeChat(c);
    r.append(b, d); return r;
  }) : [el('div', filter ? 'No chats match' : 'No chats yet', 'px-3 py-2 text-xs soft')]));
}
function removeChat(c) { chats = chats.filter(x => x !== c); if (current === c) current = null; save(); render(); }
function rename(c, node) {
  const i = el('input', '', 'flex-1 min-w-0 px-3 py-2 bg-transparent text-[15px] font-medium'); i.value = c.title; node.replaceWith(i); i.focus(); i.select();
  let finished = false;
  const done = ok => { if (finished) return; finished = true; if (ok && i.value.trim()) { c.title = i.value.trim().slice(0, 60); save(); } i.replaceWith(node); render(); };
  i.onkeydown = e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); }; i.onblur = () => done(true);
}

/* ---------- asking ---------- */
function setBusy(b) {
  busy = b; $('send').replaceChildren(icon(b ? 'stop' : 'send')); $('send').ariaLabel = b ? 'Stop' : 'Send';
  $('send').disabled = !b && !$('input').value.trim(); $('send').style.opacity = $('send').disabled ? .4 : 1;
}

async function ask(chat, q) {
  setBusy(true);
  const m = { pending: true, status: 'Thinking…', steps: [], text: '', q, model: chosen };
  chat.messages.push(m); renderMessages(); renderHistory();
  const t0 = Date.now(); abort = new AbortController();
  try {
    const res = await fetch(API + '/v1/chat', { method: 'POST', headers: auth(), body: JSON.stringify({ message: q, model: chosen }), signal: abort.signal });
    if (!res.ok) { m.error = true; m.text = (await res.json().catch(() => ({}))).error?.message || 'Something went wrong.'; }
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
          else if (ev === 'done') { m.confidence = data.confidence; m.answered = data.answered; m.generated = data.generated; }
          if (chat === current) touch(m);
        }
      }
    }
  } catch (e) {
    if (e.name === 'AbortError') m.text = m.text || '(stopped)';
    else { m.error = true; m.text = m.text || 'Cannot reach the server. Check that it is running (npm run server).'; ping(); }
  }
  m.pending = false; m.streaming = false; m.secs = Math.max(1, Math.round((Date.now() - t0) / 1000));
  abort = null; save(); setBusy(false); if (chat === current) touch(m);
}

function send() {
  if (busy) { abort?.abort(); return; }
  const q = $('input').value.trim();
  if (!q) return;
  const first = !current;
  if (first) { current = { title: q.slice(0, 40), messages: [] }; chats.unshift(current); }
  current.messages.push({ me: true, text: q }); $('input').value = '';
  if (first) render(); else renderMessages();
  fit(); ask(current, q);
}

/* ---------- wiring ---------- */
function fit() { const t = $('input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 200) + 'px'; }
const setSide = open => { $('side').classList.toggle('hidden', !open); $('side').classList.toggle('flex', open); $('backdrop').classList.toggle('hidden', !open); };
const newChat = () => { current = null; render(); $('input').focus(); };
$('send').onclick = send;
$('input').oninput = () => { fit(); setBusy(busy); };
$('input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
$('toggle').onclick = () => setSide($('side').classList.contains('hidden'));
$('backdrop').onclick = () => setSide(false);
$('newChat').onclick = newChat;
$('search').oninput = e => { const v = /** @type {HTMLInputElement} */ (e.target).value; filter = v.trim().toLowerCase(); $('clearSearch').hidden = !v; renderHistory(); };
$('clearSearch').onclick = () => { $('search').value = ''; $('search').dispatchEvent(new Event('input')); $('search').focus(); };
$('pick').onclick = () => $('menu').classList.toggle('hidden');
$('more').onclick = () => $('moreMenu').classList.toggle('hidden');
$('renameChat').onclick = () => { $('moreMenu').classList.add('hidden'); rename(current, $('title')); };
$('deleteChat').onclick = () => { $('moreMenu').classList.add('hidden'); removeChat(current); };
$('retrain').onclick = () => toast('Run npm run train in your terminal. The chat updates by itself.');
$('down').onclick = () => $('messages').scrollTo({ top: $('messages').scrollHeight, behavior: 'smooth' });
$('messages').onscroll = () => { const b = $('messages'); $('down').hidden = b.scrollHeight - b.scrollTop - b.clientHeight < 200; };
document.addEventListener('click', e => {
  const t = /** @type {Node} */ (e.target);
  if (!$('pickWrap').contains(t)) $('menu').classList.add('hidden');
  if (!$('titleWrap').contains(t)) $('moreMenu').classList.add('hidden');
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('menu').classList.add('hidden'); $('moreMenu').classList.add('hidden'); if (busy) abort?.abort(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); newChat(); }
  if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); $('input').focus(); }
});

const hr = new Date().getHours();
$('hello').replaceChildren(logo('mr-3 w-11 h-11 md:w-12 md:h-12 shrink-0'), `Good ${hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'}, Arijit`);
$('clearSearch').replaceChildren(icon('cross', { size: 16 })); $('more').replaceChildren(icon('more')); $('down').replaceChildren(icon('down'));
setBusy(false); render(); ping(); setInterval(ping, 10000);
