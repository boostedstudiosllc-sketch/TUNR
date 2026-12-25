// The words a sender reads about their message. "Sent" means a provider took it, never that it arrived.
import { clock } from './dom.js';

export function explain({ state, deliveries }, who, held, sent) {
  if (state === 'acked') return `${who} has seen your message. Everything still waiting was cancelled.`;
  if (state === 'waiting') return `It was sent. This page changes the moment ${who} taps “Got it”.`;
  if (state === 'unanswered') return `It was sent, but ${who} has not tapped “Got it”. Nothing more will be sent. If they answer later, it shows here.`;
  if (state === 'failed') {
    return deliveries.some((d) => d.state === 'failed')
      ? `Every channel we tried turned the message down, so ${who} has not received it. The reasons are on the board.`
      : `Your message was called off before it went out, so ${who} has not received it.`;
  }
  if (held) return `${who} is not to be disturbed right now. Your message has not been sent yet. It goes out at ${clock(held)}.`;
  return `This page updates by itself. You can close it and come back: the answer will be here${sent.loudness === 'nudge' ? '' : ', and one “Got it” stops the rest'}.`;
}

/** One row of the board: what happened, and why if there is a reason. */
export function line(d) {
  const time = d.at ? clock(d.at) : '';
  if (d.state === 'waiting') {
    if (d.reason === 'quiet_hours') return [`Held until ${time}`, null];
    return [d.at && new Date(d.at) - Date.now() > 5000 ? `Due ${time}` : 'Next', d.reason];
  }
  if (d.state === 'sending') return ['Sending', null];
  if (d.state === 'sent') return [`Sent ${time}`, null];
  if (d.state === 'failed') return ['Failed', d.reason || 'The provider would not accept it and gave no reason.'];
  return d.reason ? ['Cancelled', d.reason] : ['Not needed', null];
}
