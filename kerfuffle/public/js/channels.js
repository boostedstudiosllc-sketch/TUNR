// What each channel type is called, and what its owner has to type in to connect it.
export const CHANNELS = {
  push: { name: 'Push notification', short: 'push', pitch: 'On this device. One tap, nothing to type.' },
  sms: { name: 'Text message', short: 'text', pitch: 'To your mobile.', label: 'Mobile number', hint: 'With the country code, like +1 555 010 0123.', input: { type: 'tel', autocomplete: 'tel', inputmode: 'tel', placeholder: '+1 555 010 0123' } },
  voice: { name: 'Phone call', short: 'call', pitch: 'Rings, then reads it out.', label: 'Phone number', hint: 'With the country code, like +1 555 010 0123. We call it and read out a code.', input: { type: 'tel', autocomplete: 'tel', inputmode: 'tel', placeholder: '+1 555 010 0123' } },
  email: { name: 'Email', short: 'email', pitch: 'Another address.', label: 'Email address', hint: 'We send a code to it.', input: { type: 'email', autocomplete: 'email', inputmode: 'email', placeholder: 'you@example.com' } },
  slack: { name: 'Slack', short: 'Slack', pitch: 'Posts to a channel you pick.', label: 'Incoming webhook link', hint: 'In Slack, add the Incoming Webhooks app, choose where it posts, and copy the link it gives you.', input: { type: 'url', placeholder: 'https://hooks.slack.com/services/…' } },
  discord: { name: 'Discord', short: 'Discord', pitch: 'Posts to a channel you pick.', label: 'Webhook link', hint: 'In Discord: channel settings, Integrations, Webhooks, New webhook, Copy webhook URL.', input: { type: 'url', placeholder: 'https://discord.com/api/webhooks/…' } },
  telegram: { name: 'Telegram', short: 'Telegram', pitch: 'From our bot to you.', label: 'Your Telegram chat number', hint: 'Start a chat with this server’s bot first, or it is not allowed to write to you. Your chat number is digits only.', input: { type: 'text', inputmode: 'numeric', placeholder: '123456789' } },
  ntfy: { name: 'ntfy', short: 'ntfy', pitch: 'For the ntfy app.', label: 'Topic name', hint: 'Pick a long, hard-to-guess topic and subscribe to it in the ntfy app. Anyone who knows the topic can read it.', input: { type: 'text', autocapitalize: 'none', placeholder: 'dana-x7k2m9q4' } },
  log: { name: 'Server log', short: 'log', pitch: 'Development only.', label: 'Any label', hint: 'Messages are written to the server log.', input: { type: 'text', placeholder: 'test' } },
};
export const ORDER = Object.keys(CHANNELS);
export const channelName = (type) => CHANNELS[type]?.name || type;

/** "push, text and email" */
export function listOf(types) {
  const names = [...new Set(types)].map((t) => CHANNELS[t]?.short || t);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
export const LOUDNESS = {
  nudge: 'First channel only, once.',
  fuss: 'One channel after another, a minute apart.',
  kerfuffle: 'Every channel at once. Again after five minutes.',
};
export const LEVELS = Object.keys(LOUDNESS);
