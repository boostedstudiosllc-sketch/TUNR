// Small helpers shared by the app pages. Text always goes in as text, never as HTML.

/** h('p', {class:'x', onclick:fn, text:'hi'}, child, …) */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') el.textContent = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, value);
  }
  el.append(...kids.flat(Infinity).filter((kid) => kid !== null && kid !== undefined && kid !== false));
  return el;
}
export const byId = (id) => document.getElementById(id);

/** Browser storage that may be switched off: a miss reads as null. */
export const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* quiet: only saves retyping */ } },
  drop(key) { try { localStorage.removeItem(key); } catch { /* quiet: nothing was stored */ } },
  /** Drops everything of ours, or only what `stale(key, value)` picks. */
  clear(stale = () => true) {
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith('kf.') && stale(key, store.get(key))) store.drop(key);
    } catch { /* quiet: storage is switched off, so nothing was stored */ }
  },
};

/** Show or clear an error line. `retry` adds a Try again button. */
export function problem(slot, error, retry) {
  if (!error) return slot.replaceChildren();
  const message = typeof error === 'string' ? error : error.message;
  slot.replaceChildren(h('p', { class: 'problem', role: 'alert' }, h('span', { text: message }),
    retry && h('button', { type: 'button', class: 'btn btn-small', text: 'Try again', onclick: retry })));
}

/** Run an async job behind a button: busy while it runs, error shown in `slot`. Returns undefined on failure. */
export async function busy(button, slot, job) {
  if (button?.dataset.busy !== undefined) return undefined;
  if (button) { button.dataset.busy = ''; button.setAttribute('aria-busy', 'true'); }
  if (slot) problem(slot);
  try {
    return await job();
  } catch (error) {
    if (slot) problem(slot, error); else toast(error.message);
    return undefined;
  } finally {
    if (button) { delete button.dataset.busy; button.removeAttribute('aria-busy'); }
  }
}

let toastTimer;
export function toast(message) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const el = h('p', { class: 'toast', role: 'status', text: message });
  document.body.append(el);
  toastTimer = setTimeout(() => el.remove(), 5000);
}

export async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    toast('This browser blocked copying. Press and hold the link to copy it.');
    return;
  }
  const was = button.textContent;
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = was; }, 1800);
}
/** Copy and Share buttons for a page link. */
export function shareButtons(url, name) {
  const copyBtn = h('button', { type: 'button', class: 'btn btn-main', text: 'Copy link', onclick: () => copy(url, copyBtn) });
  const share = navigator.share && h('button', { type: 'button', class: 'btn', text: 'Share', onclick: () =>
    navigator.share({ title: `Get hold of ${name}`, url }).catch((e) => { if (e.name !== 'AbortError') toast(`The share sheet would not open. (${e.message})`); }) });
  return h('div', { class: 'row' }, copyBtn, share);
}

/* time */
export const clock = (when) => new Date(when).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export function ago(when) {
  const s = Math.max(0, (Date.now() - new Date(when)) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  const d = new Date(when);
  if (s < 86400 && d.getDate() === new Date().getDate()) return clock(when);
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + `, ${clock(when)}`;
}
export function span(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} ${s === 1 ? 'second' : 'seconds'}`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
export const firstName = (name) => (name || '').trim().split(/\s+/)[0] || 'them';
