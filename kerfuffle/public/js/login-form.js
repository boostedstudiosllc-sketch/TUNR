import { h, busy } from './dom.js';
import { post } from './api.js';

/** The email field that starts an account or signs in. `ref` says which page it came from. */
export function loginForm({ ref, label = 'Your email', button = 'Send me a link', hint } = {}) {
  const input = h('input', { class: 'input', id: `email-${ref || 'app'}`, type: 'email', autocomplete: 'email', inputmode: 'email', required: true, maxlength: 254, placeholder: 'you@example.com' });
  const slot = h('div');
  const send = h('button', { class: 'btn btn-main', text: button });
  const form = h('form', { class: 'login', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const email = input.value.trim();
    const done = await busy(send, slot, async () => {
      if (!input.checkValidity() || !email) { input.setAttribute('aria-invalid', 'true'); input.focus(); throw new Error(email ? 'That does not look like an email address. It needs an @ and a full stop after it.' : 'Type your email address first.'); }
      input.removeAttribute('aria-invalid');
      await post('/api/login', { email, ...(ref && { ref }) });
      return true;
    });
    if (!done) return;
    const again = h('button', { type: 'button', class: 'btn btn-quiet', text: 'Use a different address', onclick: () => { box.replaceWith(form); input.focus(); } });
    const title = h('h2', { class: 'login-sent', tabindex: '-1', text: 'Check your email' });
    const box = h('div', { class: 'login-done' }, title,
      h('p', {}, 'We sent a sign-in link to ', h('b', { text: email }), '. Open it on this device. If it is not there in a minute, look in spam.'), again);
    form.replaceWith(box);
    title.focus({ preventScroll: true });
  } },
  h('div', { class: 'field' }, h('label', { for: input.id, text: label }), h('div', { class: 'joined' }, input, send), hint && h('small', { text: hint })), slot);
  return form;
}
