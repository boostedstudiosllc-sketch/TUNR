import { h, byId, store, problem, busy, clock, span, firstName } from './dom.js';
import { get, post } from './api.js';
import { LEVELS, LOUDNESS, channelName, listOf } from './channels.js';
import { loginForm } from './login-form.js';

const main = byId('main');
const handle = decodeURIComponent(location.pathname).replace(/^\/@/, '').replace(/\/+$/, '').toLowerCase();
const SENT = `kf.sent.${handle}`, NAME = 'kf.name';
const KEEP_MS = 24 * 3600e3;
let page, me = null, timer = 0, ticker = 0;

const title = (lines, cls = '') => h('h1', { class: `display focusable ${cls} ${Math.max(...lines.map((l) => l.length)) > 13 ? 'long' : ''}`, tabindex: '-1' }, lines.flatMap((l) => [h('span', { text: l }), ' ']));
function layout(left, right, acked = false) {
  main.classList.toggle('is-acked', acked);
  main.replaceChildren(h('section', { class: 'who' }, left), h('section', {}, right));
}
const rank = (level) => LEVELS.indexOf(level);

async function load() {
  try {
    // Only ask who is signed in when this browser has signed in before; guests skip the round trip.
    const [p, mine] = await Promise.all([get(`/api/p/${encodeURIComponent(handle)}`), store.get('kf.in') ? get('/api/me').catch(() => null) : null]);
    page = p; me = mine?.user || null;
  } catch (error) {
    if (error.code === 'not_found') {
      return layout([title(['Nobody', 'here yet']), h('p', { text: `There is no page at /@${handle}. Check the spelling with whoever gave you the link, or take the name yourself.` })],
        h('div', { class: 'shut' }, h('h2', { text: 'Get your own page' }), loginForm({ ref: 'landing' })));
    }
    const slot = h('div');
    layout(title(['No line']), slot);
    return problem(slot, error, load);
  }
  document.title = `Get hold of ${page.name} | Kerfuffle`;
  const last = store.get(SENT);
  if (last && Date.now() - last.at < KEEP_MS) return track(last);
  compose();
}

/* ---------- compose ---------- */
function closed() {
  const who = firstName(page.name);
  if (page.paused) return [h('h2', { text: `${who} has paused this page` }), h('p', { text: 'Nothing gets through until it is switched back on. Try another day, or another way.' })];
  if (!page.channelTypes.length) return [h('h2', { text: `${who} is not reachable yet` }), h('p', { text: me || page.allowGuests === false ? 'No channel is connected to this page, so there is nowhere to send a message.' : 'No channel is open to people who are not signed in, so there is nowhere to send a message. Signing in may help.' })];
  if (!page.allowGuests && !me) return [h('h2', { text: `Sign in to write to ${who}` }), h('p', { text: `${who} only takes messages from people who are signed in. Your email is all it needs.` }), loginForm({ ref: 'status' })];
  return null;
}

function compose(draft = {}) {
  clearTimeout(timer); clearInterval(ticker);
  const who = firstName(page.name);
  const left = [title(['Get hold', `of ${who}`]),
    page.channelTypes.length > 0 && !page.paused && h('p', { text: `Your message can reach ${who} by ${listOf(page.channelTypes)}. One “Got it” stops everything and tells you.` }),
    h('p', { class: 'hint', text: `This is ${page.name}’s page, /@${page.handle}. You never see a number or an address.` })];
  const shut = closed();
  if (shut) { if (!me) store.set('kf.next', `/@${handle}`); return layout(left, h('div', { class: 'shut' }, shut)); }

  const max = LEVELS.includes(page.maxLoudness) ? page.maxLoudness : 'kerfuffle';
  let level = rank(draft.loudness) >= 0 && rank(draft.loudness) <= rank(max) ? draft.loudness : LEVELS[Math.min(1, rank(max))];
  const known = me?.name;

  const count = h('output', { text: '0 / 280' });
  const body = h('textarea', { id: 'body', class: 'input', rows: 4, maxlength: 280, required: true, 'aria-describedby': 'body-hint', placeholder: 'Say what is going on.', oninput: () => {
    count.textContent = `${body.value.length} / 280`; count.classList.toggle('near', body.value.length > 260); body.removeAttribute('aria-invalid');
  } });
  body.value = draft.body || '';
  const from = known ? null : h('input', { id: 'from', class: 'input', maxlength: 40, autocomplete: 'name', required: true, value: store.get(NAME) || '', oninput: () => from.removeAttribute('aria-invalid') });
  const send = h('button', { class: 'btn btn-loud' });
  const setLevel = (next) => { level = next; send.className = `btn btn-loud lv-${level}`; send.textContent = level === 'fuss' ? `Fuss at ${who}` : `${level} ${who}`; };
  const loud = h('div', { class: 'loud', role: 'radiogroup', 'aria-labelledby': 'loud-label' }, LEVELS.map((l) => h('label', {},
    h('input', { type: 'radio', name: 'loud', value: l, checked: l === level, disabled: rank(l) > rank(max), onchange: () => setLevel(l) }),
    h('b', { class: `w-${l}`, text: l }),
    h('small', { text: rank(l) > rank(max) ? `Louder than ${who} allows.` : LOUDNESS[l] }))));
  setLevel(level);

  const slot = h('div');
  const form = h('form', { class: 'compose', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const text = body.value.trim(), name = known || from.value.trim();
    await busy(send, slot, async () => {
      if (!text) { body.setAttribute('aria-invalid', 'true'); body.focus(); throw new Error('Write a message first. There is nothing to send yet.'); }
      if (!name) { from.setAttribute('aria-invalid', 'true'); from.focus(); throw new Error(`Add your name, so ${who} knows who is asking.`); }
      if (!known) store.set(NAME, name);
      const { id, statusToken } = await post(`/api/p/${encodeURIComponent(handle)}/send`, { body: text, loudness: level, fromName: name });
      const sent = { id, statusToken, body: text, loudness: level, at: Date.now() };
      store.set(SENT, sent);
      track(sent, true);
    });
  } },
  h('div', { class: 'field' }, h('div', { class: 'count' }, h('label', { class: 'label', for: 'body', text: 'Message' }), count), body, h('small', { id: 'body-hint', class: 'sr', text: 'Up to 280 characters.' })),
  known ? h('p', { class: 'hint', text: `Sending as ${known}.` }) : h('div', { class: 'field' }, h('label', { for: 'from', text: 'Your name' }), from),
  h('div', { class: 'field' }, h('span', { class: 'label', id: 'loud-label', text: 'How loud?' }), loud),
  slot, send);
  layout(left, form);
  if (body.value) body.dispatchEvent(new Event('input'));
}

/* ---------- live status ---------- */
const HEADS = {
  trying: (who) => [`Trying`, who],
  held: () => ['Held for', 'quiet hours'],
  acked: () => ['Got it.'],
  unanswered: () => ['No answer', 'yet'],
  failed: () => ['It did not', 'get through'],
};
function explain(state, who, held, sent) {
  if (state === 'acked') return `${who} has seen your message. Everything still waiting was cancelled.`;
  if (state === 'unanswered') return `It was delivered, but ${who} has not tapped “Got it”. Nothing more will be sent. If they answer later, it shows here.`;
  if (state === 'failed') return `Every channel turned the message down, so ${who} has not received it. The reasons are on the board.`;
  if (held) return `${who} is not to be disturbed right now. Your message has not been sent yet. It goes out at ${clock(held)}.`;
  return `This page updates by itself. You can close it and come back: the answer will be here${sent.loudness === 'nudge' ? '' : ', and one “Got it” stops the rest'}.`;
}
function line(d) {
  const time = d.at ? clock(d.at) : '';
  if (d.state === 'waiting') {
    if (d.reason === 'quiet_hours') return [`Held until ${time}`, null];
    return [d.at && new Date(d.at) - Date.now() > 5000 ? `Due ${time}` : 'Next', d.reason];
  }
  if (d.state === 'sending') return ['Sending', null];
  if (d.state === 'sent') return [`Sent ${time}`, null];
  if (d.state === 'failed') return ['Failed', d.reason || 'The provider would not accept it and gave no reason.'];
  return ['Not needed', null];
}

function track(sent, fresh = false) {
  clearTimeout(timer); clearInterval(ticker);
  const who = firstName(page.name);
  const head = h('div'), note = h('p', { role: 'status' }), replyBox = h('div');
  const list = h('ul'), elapsed = h('span', { class: 'num' }), slot = h('div');
  const own = !me && h('div', { class: 'own' }, h('h2', { text: 'Get your own page' }),
    h('p', { text: 'One link. People reach you everywhere you choose, and nobody sees your number.' }), loginForm({ ref: 'status', button: 'Send me a link' }));
  const another = h('button', { type: 'button', class: 'btn', text: 'Write another', onclick: () => { store.drop(SENT); compose({ loudness: sent.loudness }); byId('body')?.focus(); } });
  const board = h('div', { class: 'board' }, h('div', { class: 'board-head' }, h('span', { text: `Your ${sent.loudness}` }), elapsed), list);
  layout([head, note, replyBox, h('p', { class: 'quoted', text: sent.body })], h('div', { class: 'track' }, board, slot, own, h('div', { class: 'row' }, another)));
  let shown = '', misses = 0;

  function draw(s) {
    const held = s.state === 'trying' && s.deliveries.length && s.deliveries.every((d) => d.state === 'waiting' && d.reason === 'quiet_hours') ? s.deliveries[0].at : null;
    const face = held ? 'held' : s.state;
    if (shown !== face) {
      shown = face;
      const acked = s.state === 'acked';
      main.classList.toggle('is-acked', acked);
      head.replaceChildren(title((HEADS[face] || HEADS.trying)(who), acked ? 'h-wide' : ''));
      document.title = `${acked ? 'Got it' : HEADS[face]?.(who).join(' ') || 'Sending'} | Kerfuffle`;
      if (acked) { head.firstChild.focus({ preventScroll: true }); if (!fresh || scrollY > 200) scrollTo({ top: 0 }); }
      else if (fresh) { scrollTo({ top: 0 }); head.firstChild.focus({ preventScroll: true }); }
    }
    const text = explain(s.state, who, held, sent);
    if (note.textContent !== text) note.textContent = text;
    replyBox.replaceChildren(...(s.reply ? [h('div', { class: 'reply' }, h('p', {}, h('b', { text: `${who} says` })), h('p', { text: s.reply }))] : []));
    const start = sent.at, end = s.ackedAt ? new Date(s.ackedAt) : null;
    const tick = () => { elapsed.textContent = end ? `answered in ${span(end - start)}` : s.state === 'trying' && !held ? span(Date.now() - start) : `written ${clock(start)}`; };
    clearInterval(ticker); tick();
    if (s.state === 'trying' && !held) ticker = setInterval(tick, 1000);
    // The second round is one row while it is all still to come, or all called off.
    const second = s.deliveries.filter((d) => d.round > 1), whole = second.length > 1 && second.every((d) => d.state === second[0].state) && ['waiting', 'cancelled'].includes(second[0].state);
    const rows = whole ? [...s.deliveries.filter((d) => !(d.round > 1)), { ...second[0], type: null }] : s.deliveries;
    list.replaceChildren(...(rows.length ? rows.map((d) => {
      const [state, why] = line(d);
      return h('li', {}, h('i', { class: `lamp lamp-${d.state}` }), h('span', { class: 'type', text: d.type ? `${channelName(d.type)}${d.round > 1 ? ', again' : ''}` : 'All of them again' }), h('span', { class: 'st', text: state }), why && h('span', { class: 'why', text: why }));
    }) : [h('li', {}, h('i', { class: 'lamp' }), h('span', { class: 'type', text: 'Connecting' }))]));
  }
  async function poll() {
    clearTimeout(timer);
    if (document.hidden) return; // picked up again by visibilitychange
    let next = 0;
    try {
      const s = await get(`/api/status/${encodeURIComponent(sent.id)}?token=${encodeURIComponent(sent.statusToken)}`);
      misses = 0; problem(slot); draw(s);
      const age = Date.now() - sent.at;
      if (s.state === 'trying') next = age < 60e3 ? 1500 : age < 600e3 ? 4000 : 20000;
      else if (s.state === 'unanswered') next = 20000;
      else if (s.state === 'acked' && !s.reply && s.ackedAt && Date.now() - new Date(s.ackedAt) < 300e3) next = 4000; // a reply can follow the tap
    } catch (error) {
      if (error.status === 404 || error.status === 403) { store.drop(SENT); return problem(slot, `This message can no longer be followed. ${error.message}`); }
      misses += 1;
      problem(slot, `Lost sight of your message, not the message itself. ${error.message}`, poll);
      next = Math.min(30000, 2000 * 2 ** misses);
    }
    if (next) timer = setTimeout(poll, next);
  }
  draw({ state: 'trying', deliveries: [], reply: null, ackedAt: null });
  document.onvisibilitychange = () => { if (!document.hidden && list.isConnected) poll(); };
  poll();
}

load();
