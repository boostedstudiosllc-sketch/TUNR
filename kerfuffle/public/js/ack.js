import { h, byId, problem, busy, shareButtons, clock } from './dom.js';
import { get, post } from './api.js';

const main = byId('main');
const token = location.pathname.split('/')[2] || '';
const path = `/api/k/${encodeURIComponent(token)}`;
let handle = null;

async function load() {
  let m;
  try {
    m = await get(path);
  } catch (error) {
    const slot = h('div');
    const gone = error.status === 404 || error.status === 410;
    main.replaceChildren(h('div', { class: 'hush' }, h('p', { class: 'plate', text: gone ? 'Nothing at this link' : 'Could not open your message' }), slot,
      gone && h('a', { class: 'btn', href: '/app', text: 'Open your inbox' })));
    return problem(slot, error, gone ? null : load);
  }
  handle = m.handle;
  if (m.state === 'acked') return quiet(m, true);
  document.title = `${m.fromName}: ${m.body}`.slice(0, 60);
  const slot = h('div');
  const got = h('button', { type: 'button', class: 'got', onclick: async () => {
    const done = await busy(got, slot, () => post(path, {}));
    if (done) { navigator.vibrate?.(0); quiet({ ...m, ...done }); }
  } }, h('b', { text: 'Got it' }), h('span', { text: 'Stops every channel' }));
  main.replaceChildren(
    h('div', { class: 'ack-msg' },
      h('p', { class: 'ack-from' }, `From ${m.fromName}`, !m.fromHandle && h('small', { text: 'They have no page here, so the name is only what they typed.' })),
      h('h1', { class: m.body.length > 130 ? 'long' : '', text: m.body })),
    h('div', { class: 'ack-hit' }, slot, got));
}

/** After the tap: silence first, then an optional reply, then the receiver's own link to share. */
function quiet(m, already = false) {
  document.title = 'Got it | Kerfuffle';
  const top = h('h1', { tabindex: '-1', text: 'Quiet.' });
  const replyBox = h('div');
  const answered = (text) => replyBox.replaceChildren(h('p', {}, `You told ${m.fromName}: `, h('b', { text })));
  if (m.reply) answered(m.reply);
  else {
    const input = h('input', { class: 'input', id: 'reply', maxlength: 280, autocomplete: 'off', enterkeyhint: 'send', placeholder: 'On my way.' });
    const send = h('button', { class: 'btn', text: 'Send' }), slot = h('div');
    replyBox.append(h('form', { class: 'field', onsubmit: async (e) => {
      e.preventDefault();
      const reply = input.value.trim();
      const done = await busy(send, slot, () => { if (!reply) throw new Error('Type a reply first, or just leave it. They already know you have seen it.'); return post(path, { reply }); });
      if (done) answered(done.reply || reply);
    } }, h('label', { for: 'reply', text: `Reply to ${m.fromName}, if you like` }), h('div', { class: 'joined' }, input, send), slot));
  }
  const url = handle && `${location.origin}/@${handle}`;
  main.replaceChildren(h('div', { class: 'hush' }, top,
    h('p', { role: 'status', text: already && m.ackedAt ? `You already said “Got it” at ${clock(m.ackedAt)}. Nothing more is coming.` : `Every channel has stopped. ${m.fromName} knows you have seen it.` }),
    already && h('p', { class: 'quoted', text: m.body }),
    replyBox,
    url && h('div', { class: 'after' }, h('h2', { text: 'Share your page' }), h('p', { text: 'Anyone with this link can reach you this way. They never see your number.' }), h('p', { class: 'plate', text: `/@${handle}` }), shareButtons(url, handle)),
    h('p', { class: 'hint' }, h('a', { href: '/app', text: 'Your inbox and settings' }))));
  top.focus({ preventScroll: true });
}

load();
