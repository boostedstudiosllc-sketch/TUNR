import { h, byId, store, busy } from './dom.js';
import { post } from './api.js';
import { loginForm } from './login-form.js';

const main = byId('main');
const token = new URLSearchParams(location.search).get('token');
// Keep the one-time token out of the address bar, history and any later referrer.
if (token) history.replaceState(null, '', '/login');

function askEmail(title, text) {
  main.replaceChildren(h('h1', { class: 'display', text: title }), h('p', { text }), loginForm());
}

if (!token) askEmail('Sign in', 'No password. We email you a link that works once.');
else {
  const slot = h('div');
  const go = h('button', { type: 'button', class: 'btn btn-loud', text: 'Sign in', onclick: async () => {
    const done = await busy(go, slot, async () => {
      try { return await post('/api/login/confirm', { token }); } catch (error) {
        if (error.status >= 400 && error.status < 429) { askEmail('Link used up', `${error.message} Enter your email and we will send a fresh one.`); return null; }
        throw error;
      }
    });
    if (!done) return;
    store.set('kf.in', true);
    const next = store.get('kf.next');
    store.drop('kf.next');
    location.replace(typeof next === 'string' && /^\/@[a-z0-9_-]+$/.test(next) ? next : '/app');
  } });
  main.replaceChildren(h('h1', { class: 'display', text: 'One more tap' }), h('p', { text: 'This signs you in on this device.' }), go, slot);
}
