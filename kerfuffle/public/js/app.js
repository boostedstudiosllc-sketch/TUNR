import { h, byId, store, problem, busy, toast, shareButtons, ago, span } from './dom.js';
import { api, get, post } from './api.js';
import { CHANNELS, ORDER, LEVELS, channelName } from './channels.js';
import { loginForm } from './login-form.js';
import { pushTarget, onPushCode, pushProblem } from './push.js';

const root = byId('app');
const VIEWS = { inbox: ['Inbox', inboxView], channels: ['Channels', channelsView], rules: ['Rules', rulesView] };
let user, channels = [], available = [], phoneConsent = '', inbox = null, inboxError = null, poller = 0;

const params = new URLSearchParams(location.search);
const ref = ['landing', 'status', 'ack'].includes(params.get('ref')) ? params.get('ref') : undefined;
const brand = () => h('a', { class: 'brand', href: '/' }, h('img', { src: '/favicon.svg', alt: '', width: 34, height: 34 }), h('b', { text: 'Kerfuffle' }));
const pageUrl = () => `${location.origin}/@${user.handle}`;
const only = (...kids) => root.replaceChildren(h('header', { class: 'mast' }, brand()), h('main', { class: 'single' }, kids));

/* ---------- start ---------- */
async function load() {
  try {
    take(await get('/api/me'));
    store.set('kf.in', true);
  } catch (error) {
    if (error.status === 401) { store.drop('kf.in'); return signedOut(); }
    const slot = h('div');
    only(h('h1', { class: 'display', text: 'No line' }), slot);
    return problem(slot, error, load);
  }
  if (!user.handle) return claim();
  shell();
}
const take = (me) => { ({ user, channels, available } = me); phoneConsent = me.phoneConsent || ''; };
/** Any call can find the session gone; then the sign-in screen is the honest answer. */
async function call(method, path, body) {
  try { return await api(method, path, body); } catch (error) {
    if (error.status === 401) { store.drop('kf.in'); clearInterval(poller); signedOut('You have been signed out, so that was not saved. Sign in again to carry on.'); }
    throw error;
  }
}

function signedOut(note) {
  only(h('h1', { class: 'display', text: ref ? 'Get your page' : 'Sign in' }),
    note && h('p', { class: 'problem', role: 'alert' }, h('span', { text: note })),
    h('p', { class: 'lede', text: 'We email you a link. Opening it signs you in, makes your page if you do not have one, and connects that address as your first channel. No password.' }),
    loginForm({ ref }));
}

/** Says whose account this is, so nobody connects a phone to a stranger's page by following their link. */
function signedInAs(warn) {
  const out = h('button', { type: 'button', class: 'linkish', text: 'Sign out', onclick: () => busy(out, null, signOut) });
  return h('p', { class: 'whoami' }, h('span', {}, 'Signed in as ', h('b', { text: user.email })), out, warn && h('small', { text: 'Not your address? Sign out before you connect anything.' }));
}
async function signOut() {
  // Push would go on showing messages to whoever uses this device next.
  const push = channels.find((c) => c.id === store.get('kf.push'));
  if (push) {
    if (!await ask('Sign out and stop push here?', 'Push is removed from your channels, so your messages do not show on this device any more. Your other channels carry on.', 'Sign out')) return;
    await call('DELETE', `/api/channels/${push.id}`);
  }
  await call('POST', '/api/logout');
  leave('/');
}
/** The next person at this browser finds nothing: not who was here, nor what they sent. */
function leave(to) { store.clear(); clearInterval(poller); location.href = to; }

/* ---------- first run: one screen, then the link ---------- */
const slug = (text) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };

function claim() {
  let touched = false;
  const name = h('input', { class: 'input', id: 'name', maxlength: 40, autocomplete: 'name', value: user.name || '', oninput: () => { if (!touched) handle.value = slug(name.value); show(); } });
  const handle = h('input', { class: 'input', id: 'handle', maxlength: 30, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'aria-describedby': 'handle-hint', oninput: () => { touched = true; const at = handle.selectionStart; handle.value = handle.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''); handle.setSelectionRange(at, at); show(); } });
  const plate = h('p', { class: 'bigplate', 'aria-hidden': 'true' });
  const show = () => { plate.textContent = `/@${handle.value || 'you'}`; handle.removeAttribute('aria-invalid'); };
  handle.value = slug(name.value); show();
  const slot = h('div'), go = h('button', { class: 'btn btn-main btn-wide', text: 'Claim it' });
  only(h('h1', { class: 'display', text: 'Name your page' }), signedInAs(true), plate,
    h('form', { class: 'stack', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      await busy(go, slot, async () => {
        if (!name.value.trim()) { name.focus(); throw new Error('Add the name people know you by. It is what senders see.'); }
        if (handle.value.length < 3) { handle.setAttribute('aria-invalid', 'true'); handle.focus(); throw new Error('A handle needs at least 3 characters.'); }
        ({ user } = await call('PATCH', '/api/me', { name: name.value.trim(), handle: handle.value, timezone: zone() }));
        ready();
      });
    } },
    h('div', { class: 'field' }, h('label', { for: 'name', text: 'Your name' }), name, h('small', { text: 'Senders see this, and nothing else about you.' })),
    h('div', { class: 'field' }, h('label', { for: 'handle', text: 'Handle' }), handle, h('small', { id: 'handle-hint', text: 'Small letters, numbers, - and _. 3 to 30 characters.' })),
    slot, go));
  name.focus();
}

function ready() {
  const email = channels.find((c) => c.type === 'email' && c.verified);
  const push = available.includes('push') && !channels.some((c) => c.type === 'push');
  only(h('h1', { class: 'display', text: 'You are live' }), signedInAs(),
    h('p', { class: 'bigplate', text: `/@${user.handle}` }),
    h('p', { class: 'lede', text: 'Send this link to the people who are always trying to reach you. Put it in your email signature. Tape it to the lift.' }),
    shareButtons(pageUrl(), user.name),
    h('div', { class: 'next' },
      h('h2', { text: email ? 'Email is already on' : 'Connect a first channel' }),
      h('p', { text: email ? `Messages reach you at ${email.label}. You can remove it whenever you like. Email is easy to miss, so add something louder.` : 'Your page has no channel yet, so messages have nowhere to go. Add one now.' }),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn', text: push ? 'Turn on push on this device' : 'Add a channel', onclick: () => { adding = push ? 'push' : null; location.hash = 'channels'; shell(); } }),
        h('button', { type: 'button', class: 'btn btn-quiet', text: 'Go to my inbox', onclick: () => { location.hash = 'inbox'; shell(); } }))));
  document.querySelector('h1').setAttribute('tabindex', '-1');
  document.querySelector('h1').focus();
}

/* ---------- the dashboard frame ---------- */
let body, tabs;
function shell() {
  tabs = h('nav', { class: 'tabs', 'aria-label': 'Your page' }, Object.entries(VIEWS).map(([key, [name]]) => h('a', { href: `#${key}`, 'data-view': key }, h('span', { text: name }), key === 'inbox' && h('i', { class: 'badge', hidden: true }))));
  body = h('main', { class: 'view', id: 'view', tabindex: '-1' });
  const copyRow = shareButtons(pageUrl(), user.name);
  copyRow.querySelector('.btn-main').className = 'btn btn-small';
  copyRow.querySelectorAll('.btn').forEach((b) => b.classList.add('btn-small'));
  root.replaceChildren(h('header', { class: 'mast' }, brand(), h('div', { class: 'mylink' }, h('a', { href: `/@${user.handle}`, text: `/@${user.handle}` }), copyRow)), h('div', { class: 'frame' }, h('div', { class: 'side' }, tabs), body));
  route();
  loadInbox();
  clearInterval(poller);
  poller = setInterval(() => { if (!document.hidden) loadInbox(); }, 10000);
}
const view = () => (VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'inbox');
function route() {
  if (!body?.isConnected) return;
  const now = view();
  for (const a of tabs.children) a.toggleAttribute('aria-current', a.dataset.view === now);
  for (const a of tabs.children) if (a.dataset.view === now) a.setAttribute('aria-current', 'page');
  VIEWS[now][1]();
  badge();
}
window.addEventListener('hashchange', () => { route(); scrollTo(0, 0); body?.focus({ preventScroll: true }); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && body?.isConnected) loadInbox(); });

function badge() {
  const open = (inbox || []).filter((m) => m.state === 'open').length;
  const el = tabs?.querySelector('.badge');
  if (el) { el.hidden = !open; el.textContent = open; el.setAttribute('aria-label', `${open} waiting`); }
  document.title = `${open ? `(${open}) ` : ''}${VIEWS[view()][0]} | Kerfuffle`;
}
const paused = () => user.paused && h('div', { class: 'strip' }, h('p', { text: 'Your page is paused. Nothing gets through.' }), h('button', { type: 'button', class: 'btn btn-small', text: 'Switch it back on', onclick: async (e) => { if (await busy(e.target, null, () => save({ paused: false }))) route(); } }));

/* ---------- inbox ---------- */
async function loadInbox() {
  const before = JSON.stringify([inbox, inboxError?.message]);
  try { inbox = (await call('GET', '/api/inbox')).messages; inboxError = null; } catch (error) { if (error.status === 401) return; inboxError = error; }
  if (JSON.stringify([inbox, inboxError?.message]) === before) return;
  badge();
  // Never pull the page from under someone who is typing a reply.
  if (view() === 'inbox' && body.isConnected && !(body.contains(document.activeElement) && document.activeElement.matches('input,textarea'))) inboxView();
}
function inboxView() {
  const slot = h('div');
  const head = h('div', { class: 'headrow' }, h('h1', { class: 'display', text: 'Inbox' }), signedInAs());
  if (!inbox && !inboxError) return body.replaceChildren(head, h('div', { class: 'ghost', role: 'status' }, h('span', { class: 'sr', text: 'Loading your messages' }), h('i'), h('i')));
  body.replaceChildren(...[paused(), head, slot].filter(Boolean));
  if (inboxError) problem(slot, inbox ? `Could not check for new messages. ${inboxError.message}` : inboxError, loadInbox);
  if (!inbox) return;
  if (!inbox.length) {
    return body.append(h('div', { class: 'empty' }, h('p', { class: 'hush-word', text: 'Quiet.' }), h('p', { text: 'Nobody has sent you anything yet. Share your link, or try it on yourself.' }),
      h('div', { class: 'row' }, h('a', { class: 'btn btn-main', href: `/@${user.handle}`, text: 'Send yourself one' }))));
  }
  const open = inbox.filter((m) => m.state === 'open'), done = inbox.filter((m) => m.state !== 'open');
  body.append(open.length ? h('ul', { class: 'open' }, open.map(message)) : h('p', { class: 'allquiet', text: 'Nothing waiting. All quiet.' }),
    done.length ? h('section', { class: 'past' }, h('h2', { text: 'Earlier' }), h('ul', {}, done.map(message))) : '');
}
function message(m) {
  const slot = h('div'), open = m.state === 'open';
  const after = async (job, button, words) => { const out = await busy(button, slot, job); if (out) { if (words) toast(words); inboxView(); badge(); } };
  const reply = h('input', { class: 'input', id: `r${m.id}`, maxlength: 280, placeholder: 'Reply (optional)', 'aria-label': `Reply to ${m.fromName}`, autocomplete: 'off' });
  const got = h('button', { class: open ? 'btn btn-got' : 'btn', text: open ? 'Got it' : 'Send reply' });
  const block = h('button', { type: 'button', class: 'btn btn-small btn-quiet', text: 'Block', 'aria-label': `Block ${m.fromName}`, onclick: async () => {
    if (!await ask(`Block ${m.fromName}?`, m.fromHandle ? 'They will not be able to send you anything. You can undo this under Rules.' : 'They have no page, so this blocks the account or connection they used. You can undo this under Rules.', 'Block')) return;
    after(async () => { await call('POST', `/api/inbox/${m.id}/block`); if (open) m.state = 'acked'; blocks = null; return true; }, block, `${m.fromName} is blocked.`);
  } });
  const form = (open || !m.reply) && h('form', { class: 'answer', onsubmit: (e) => {
    e.preventDefault();
    const text = reply.value.trim();
    after(async () => {
      if (!open && !text) throw new Error('Type a reply first.');
      Object.assign(m, await call('POST', `/api/inbox/${m.id}/ack`, text ? { reply: text } : {}));
      return true;
    }, got, open ? `${m.fromName} knows. Everything else is cancelled.` : 'Reply sent.');
  } }, reply, got);
  return h('li', { class: `msg ${open ? 'is-open' : ''}` },
    h('p', { class: 'msg-top' }, h('b', { text: m.fromName }), h('span', { text: m.fromHandle ? `/@${m.fromHandle}` : 'guest, name not checked' }), h('span', { class: `w-${m.loudness}`, text: m.loudness }), h('time', { datetime: m.createdAt, text: ago(m.createdAt) })),
    h('p', { class: 'msg-body', text: m.body }),
    !open && h('p', { class: 'msg-end' }, m.ackedAt ? `Got it after ${span(new Date(m.ackedAt) - new Date(m.createdAt))}.` : 'Closed.', m.reply && [' You replied: ', h('b', { text: m.reply })]),
    open ? form : form && h('details', {}, h('summary', { text: 'Add a reply' }), form), slot, block);
}

/** A yes/no question before anything that cannot be taken back lightly. */
function ask(title, text, yes) {
  return new Promise((resolve) => {
    const box = h('dialog', { 'aria-labelledby': 'ask-title', onclose: () => { box.remove(); resolve(box.returnValue === 'yes'); } },
      h('form', { method: 'dialog' }, h('h2', { id: 'ask-title', text: title }), h('p', { text }), h('div', { class: 'row' }, h('button', { class: 'btn btn-stop', value: 'yes', text: yes }), h('button', { class: 'btn', value: 'no', autofocus: true, text: 'Keep things as they are' }))));
    document.body.append(box);
    box.showModal();
  });
}

/* ---------- channels ---------- */
let adding = null;
function channelsView(focusId) {
  const list = h('ol', { class: 'chans' }, channels.map(channelRow));
  const types = ORDER.filter((t) => available.includes(t));
  const verified = channels.filter((c) => c.verified).length;
  body.replaceChildren(...[paused(), h('h1', { class: 'display', text: 'Channels' }), signedInAs(),
    h('p', { class: 'lede', text: channels.length ? 'The top one gets every nudge, and a fuss works its way down. Put the one you notice fastest first.' : 'No channels, so nothing can reach you. Add one below.' }),
    channels.length ? list : '',
    h('section', { class: 'add' }, h('h2', { text: verified ? 'Add another' : 'Add a channel' }),
      types.length ? h('div', { class: 'kinds' }, types.map((t) => h('button', { type: 'button', class: 'kind', id: `add-${t}`, 'aria-expanded': String(adding === t), onclick: () => { adding = adding === t ? null : t; channelsView(adding ? 'target' : `add-${t}`); } }, h('b', { text: channelName(t) }), h('span', { text: CHANNELS[t]?.pitch || '' })))) : h('p', { text: 'This server has no channels set up. Whoever runs it needs to configure one.' }),
      adding && addForm(adding))].filter(Boolean));
  if (typeof focusId === 'string') byId(focusId)?.focus();
}
function channelRow(c, i) {
  const slot = h('div'), name = channelName(c.type);
  const move = (by) => async (e) => {
    const ids = channels.map((x) => x.id);
    ids.splice(i + by, 0, ...ids.splice(i, 1));
    const done = await busy(e.currentTarget, slot, () => call('PUT', '/api/channels/order', { ids }));
    if (done) { channels = done.channels; const at = i + by; channelsView(at === 0 ? `down-${c.id}` : at === channels.length - 1 ? `up-${c.id}` : `${by < 0 ? 'up' : 'down'}-${c.id}`); toast(`${name} is now number ${at + 1}.`); }
  };
  const arrow = (dir, by, off) => h('button', { type: 'button', class: `arrow arrow-${dir}`, id: `${dir}-${c.id}`, disabled: off, 'aria-label': `Move ${name} ${dir}`, onclick: move(by) });
  const test = h('button', { type: 'button', class: 'btn btn-small', text: 'Test', 'aria-label': `Test ${name}`, onclick: async () => {
    if (await busy(test, slot, () => call('POST', `/api/channels/${c.id}/test`))) { c.problem = null; row.querySelector('.chan-bad')?.remove(); toast(`Test sent. Check your ${CHANNELS[c.type]?.short || c.type}.`); }
  } });
  const remove = h('button', { type: 'button', class: 'btn btn-small btn-quiet', text: 'Remove', 'aria-label': `Remove ${name}`, onclick: async () => {
    if (!await ask(`Remove ${name.toLowerCase()}?`, `Messages will stop going to ${c.label}. You can add it again later.`, 'Remove')) return;
    if (await busy(remove, slot, () => call('DELETE', `/api/channels/${c.id}`))) { channels = channels.filter((x) => x !== c); channelsView(); toast(`${name} removed.`); }
  } });
  const row = h('li', { class: `chan ${c.verified ? '' : 'is-new'}` },
    h('span', { class: 'pos', text: i + 1, 'aria-hidden': 'true' }),
    h('div', { class: 'chan-name' }, h('b', { text: name }), h('span', { text: c.label })),
    h('div', { class: 'arrows' }, arrow('up', -1, i === 0), arrow('down', 1, i === channels.length - 1)),
    c.verified ? h('div', { class: 'row chan-do' }, test, remove) : h('div', { class: 'row chan-do' }, remove),
    c.verified && c.problem && h('p', { class: 'chan-bad problem' }, h('span', { text: `Last delivery failed. ${c.problem}` })),
    !c.verified && codeForm(c), slot);
  return row;
}
function codeForm(c) {
  const slot = h('div'), go = h('button', { class: 'btn btn-main', text: 'Confirm' });
  const code = h('input', { class: 'input code', id: `code-${c.id}`, inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, pattern: '[0-9]*', oninput: () => { code.value = code.value.replace(/\D/g, ''); if (code.value.length === 6) form.requestSubmit(); } });
  const form = h('form', { class: 'field codeform', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const done = await busy(go, slot, () => { if (code.value.length !== 6) throw new Error('The code has 6 digits.'); return call('POST', `/api/channels/${c.id}/verify`, { code: code.value }); });
    if (!done) return code.select();
    adding = null;
    try { take(await get('/api/me')); } catch { Object.assign(c, done.channel); /* quiet: the channel is confirmed; only the new order waits for a reload */ }
    channelsView();
    toast(`${channelName(c.type)} is on.`);
  } }, h('label', { for: code.id, text: c.type === 'voice' ? 'Type the 6 digits we read out' : `Type the 6-digit code we sent to your ${CHANNELS[c.type]?.short || c.type}` }), h('div', { class: 'joined' }, code, go), h('small', { text: 'It works for 10 minutes. To get a new one, add the same channel again.' }), slot);
  return form;
}
function addForm(type) {
  const kind = CHANNELS[type], phone = type === 'sms' || type === 'voice';
  const slot = h('div'), blocked = type === 'push' && pushProblem();
  if (blocked) return h('div', { class: 'addform' }, h('p', { class: 'problem' }, h('span', { text: blocked })));
  const target = kind.input && h('input', { class: 'input', id: 'target', autocomplete: 'off', spellcheck: 'false', ...kind.input });
  const consent = phone && h('input', { type: 'checkbox', id: 'consent' });
  const go = h('button', { class: 'btn btn-main', id: type === 'push' ? 'target' : undefined, text: type === 'push' ? 'Turn on push here' : type === 'voice' ? 'Call me with a code' : 'Send me a code' });
  return h('form', { class: 'addform', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const done = await busy(go, slot, async () => {
      const value = target?.value.trim();
      if (target && !value) { target.focus(); throw new Error(`Fill in the ${kind.label.toLowerCase()} first.`); }
      if (phone && !consent.checked) { consent.focus(); throw new Error('Tick the box to agree to texts or calls. We cannot contact a phone without it.'); }
      return call('POST', '/api/channels', { type, target: type === 'push' ? await pushTarget() : value, ...(phone && { consent: true }) });
    });
    if (!done) return;
    adding = null;
    if (type === 'push') store.set('kf.push', done.channel.id); // so signing out can stop it
    channels = [...channels.filter((c) => c.id !== done.channel.id), done.channel];
    channelsView(`code-${done.channel.id}`);
  } },
  target ? h('div', { class: 'field' }, h('label', { for: 'target', text: kind.label }), target, h('small', { text: kind.hint })) : h('p', { text: 'Your browser will ask for permission. We then send a code to this device to check it works.' }),
  phone && h('div', { class: 'consent' }, h('label', { class: 'check' }, consent, h('span', { text: phoneConsent || 'I agree that Kerfuffle may text or call this number when someone sends me a message. Message and data rates may apply. Reply STOP to end texts, or remove the channel here at any time.' }))),
  signedInAs(true), slot, h('div', { class: 'row' }, go, h('button', { type: 'button', class: 'btn btn-quiet', text: 'Cancel', onclick: () => { adding = null; channelsView(`add-${type}`); } })));
}
// The code push arrives on this very device, so there is no reason to make anyone retype it.
onPushCode((code) => {
  const waiting = channels.find((c) => c.type === 'push' && !c.verified), input = waiting && byId(`code-${waiting.id}`);
  if (input && !input.value) { input.value = code; input.dispatchEvent(new Event('input')); }
});

/* ---------- rules ---------- */
let blocks = null;
async function save(patch) { ({ user } = await call('PATCH', '/api/me', patch)); return true; }
/** Saves on change; puts the old value back if the server says no. */
function setting(input, slot, read, undo) {
  input.addEventListener('change', async () => {
    try { problem(slot); await save(read()); toast('Saved.'); } catch (error) { undo(); problem(slot, `Not saved. ${error.message}`); }
  });
  return input;
}
function toggle(key, title, text, words) {
  const slot = h('div');
  const input = h('input', { type: 'checkbox', role: 'switch', id: `t-${key}`, checked: user[key], 'aria-describedby': `d-${key}` });
  setting(input, slot, () => ({ [key]: input.checked }), () => { input.checked = user[key]; });
  if (words) input.addEventListener('change', () => { input.closest('.rule').classList.toggle('is-hot', input.checked); });
  return h('div', { class: `rule ${words && user[key] ? 'is-hot' : ''}` }, h('label', { class: 'switch', for: input.id }, h('b', { text: title }), input), h('p', { id: `d-${key}`, text }), slot);
}
function rulesView() {
  const maxSlot = h('div'), quietSlot = h('div'), blockBox = h('div'), dangerSlot = h('div');
  const words = { nudge: 'One channel, once, whatever they pick.', fuss: 'Channels in turn, never all together.', kerfuffle: 'Anything goes.' };
  const loud = h('div', { class: 'loud', role: 'radiogroup', 'aria-labelledby': 'max-label' }, LEVELS.map((l) => h('label', {}, h('input', { type: 'radio', name: 'max', value: l, checked: user.maxLoudness === l }), h('b', { class: `w-${l}`, text: l }), h('small', { text: words[l] }))));
  setting(loud, maxSlot, () => ({ maxLoudness: loud.querySelector(':checked').value }), () => { loud.querySelector(`[value=${user.maxLoudness}]`).checked = true; });

  const on = h('input', { type: 'checkbox', role: 'switch', id: 'quiet-on', checked: Boolean(user.quietStart), 'aria-describedby': 'quiet-text' });
  const time = (id, value) => h('input', { type: 'time', class: 'input', id, value, required: true });
  const from = time('quiet-from', user.quietStart || '22:00'), to = time('quiet-to', user.quietEnd || '07:00');
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { /* quiet: older browser; the saved zone and this device's zone are still offered */ }
  const tz = h('select', { class: 'input', id: 'tz' }, [...new Set([user.timezone, zone(), 'UTC', ...zones])].map((z) => h('option', { value: z, selected: z === user.timezone, text: z.replaceAll('_', ' ') })));
  const hours = h('div', { class: 'hours', hidden: !on.checked }, h('div', { class: 'field' }, h('label', { for: 'quiet-from', text: 'From' }), from), h('div', { class: 'field' }, h('label', { for: 'quiet-to', text: 'Until' }), to), h('div', { class: 'field hours-tz' }, h('label', { for: 'tz', text: 'Time zone' }), tz));
  const quietBox = h('div', { class: 'rule' }, h('label', { class: 'switch', for: 'quiet-on' }, h('b', { text: 'Quiet hours' }), on), h('p', { id: 'quiet-text', text: 'Messages are held until quiet hours end, then sent. The sender is told they are being held.' }), hours, quietSlot);
  setting(quietBox, quietSlot, () => {
    hours.hidden = !on.checked;
    if (on.checked && !(from.value && to.value)) throw new Error('Set both a start and an end time.');
    if (on.checked && from.value === to.value) throw new Error('The start and end are the same time, so quiet hours would never begin.');
    return { quietStart: on.checked ? from.value : null, quietEnd: on.checked ? to.value : null, timezone: tz.value };
  }, () => { if (on.checked && !user.quietStart) return; on.checked = Boolean(user.quietStart); hours.hidden = !on.checked; from.value = user.quietStart || from.value; to.value = user.quietEnd || to.value; tz.value = user.timezone; });

  const nameIn = h('input', { class: 'input', id: 'my-name', maxlength: 40, value: user.name, autocomplete: 'name' }), nameSlot = h('div'), nameGo = h('button', { class: 'btn', text: 'Save' });
  const nameForm = h('form', { class: 'field', onsubmit: async (e) => { e.preventDefault(); if (await busy(nameGo, nameSlot, () => { if (!nameIn.value.trim()) throw new Error('Your name cannot be empty. It is what senders see.'); return save({ name: nameIn.value.trim() }); })) toast('Saved.'); } }, h('label', { for: 'my-name', text: 'Name on your page' }), h('div', { class: 'joined' }, nameIn, nameGo), nameSlot);
  const paid = available.some((t) => t === 'sms' || t === 'voice');
  const out = h('button', { type: 'button', class: 'btn', text: 'Sign out', onclick: () => busy(out, dangerSlot, signOut) });
  const del = h('button', { type: 'button', class: 'btn btn-quiet', text: 'Delete my account', onclick: async () => {
    if (!await ask('Delete your account?', `/@${user.handle}, your channels, messages and block list are erased now. This cannot be undone.`, 'Delete everything')) return;
    if (await busy(del, dangerSlot, () => call('DELETE', '/api/me'))) leave('/');
  } });

  body.replaceChildren(h('h1', { class: 'display', text: 'Rules' }),
    toggle('paused', 'Pause everything', 'Nothing gets through, and anything still waiting is cancelled.', true),
    h('div', { class: 'rule' }, h('p', { class: 'label', id: 'max-label', text: 'Loudest you allow' }), loud, maxSlot),
    quietBox,
    toggle('allowGuests', 'Let guests write to me', 'People who are not signed in can use your link. Their names are not checked.'),
    paid ? toggle('guestsMayUsePaid', 'Guests can text and call me', 'Off means guests reach you by your other channels only.') : '',
    h('div', { class: 'rule' }, h('p', { class: 'label', text: 'Blocked' }), blockBox),
    h('div', { class: 'rule' }, nameForm),
    h('div', { class: 'rule' }, h('p', { text: `Signed in as ${user.email}.` }), h('div', { class: 'row' }, out, del), dangerSlot));
  showBlocks(blockBox);
}
async function showBlocks(box) {
  if (!blocks) {
    box.replaceChildren(h('p', { class: 'hint', role: 'status', text: 'Loading your block list' }));
    try { ({ blocks } = await call('GET', '/api/blocks')); } catch (error) { return problem(box, `Could not load your block list. ${error.message}`, () => showBlocks(box)); }
  }
  if (!blocks.length) return box.replaceChildren(h('p', { text: 'Nobody. You can block someone from their message.' }));
  const slot = h('div');
  box.replaceChildren(h('ul', { class: 'blocks' }, blocks.map((b) => {
    const undo = h('button', { type: 'button', class: 'btn btn-small', text: 'Unblock', 'aria-label': `Unblock ${b.fromName}`, onclick: async () => { if (await busy(undo, slot, () => call('DELETE', `/api/blocks/${b.id}`))) { blocks = blocks.filter((x) => x !== b); showBlocks(box); toast(`${b.fromName} can write to you again.`); } } });
    return h('li', {}, h('b', { text: b.fromName }), h('span', { class: 'hint', text: `since ${new Date(b.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}` }), undo);
  })), slot);
}

load();
