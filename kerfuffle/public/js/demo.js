// The live demo. Runs entirely in the browser: no network, no storage, no imports,
// so this file plus css/demo.css can be published on its own.
// Usage: mountDemo(document.querySelector('#demo')). The root may already hold a
// .demo-idle block (the page's headline); if not, a plain one is made.

const NS = 'http://www.w3.org/2000/svg';
const LEVELS = ['nudge', 'fuss', 'kerfuffle'];
const ORDER = ['mobile', 'laptop', 'watch', 'phone', 'pager', 'printer'];
const GUARD_MS = 550; // ignore a "Got it" that is really the tail of the first tap

/* ---------- drawing helpers: every shape is paper, then ink colour printed slightly off, then line ---------- */
const box = (x, y, w, h, r = 0) =>
  `M${x + r} ${y}H${x + w - r}q${r} 0 ${r} ${r}V${y + h - r}q0 ${r} ${-r} ${r}H${x + r}q${-r} 0 ${-r} ${-r}V${y + r}q0 ${-r} ${r} ${-r}Z`;
const print = (d, fill, dx = 4, dy = 3) =>
  `<path d="${d}" class="f-paper"/><path d="${d}" class="f-${fill}" transform="translate(${dx} ${dy})"/><path d="${d}" class="ln"/>`;
const flat = (d, fill) => `<path d="${d}" class="f-${fill} ln"/>`;
const arc = (cx, cy, r, from, to) => {
  const p = (a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)].map((n) => n.toFixed(1)).join(' ');
  return `M${p(from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${p(to)}`;
};
/** Broken arcs bursting from a point: the Kerfuffle mark, used as each device's alarm. */
const burst = (cx, cy, r, w) => `<g class="burst">
  <path class="b1" stroke-width="${w}" d="${arc(cx, cy, r, 196, 246)}${arc(cx, cy, r, 262, 292)}${arc(cx, cy, r, 306, 342)}"/>
  <path class="b2" stroke-width="${w}" d="${arc(cx, cy, r + w * 2, 188, 214)}${arc(cx, cy, r + w * 2, 226, 280)}${arc(cx, cy, r + w * 2, 294, 350)}"/>
  <path class="b3" stroke-width="${w}" d="${arc(cx, cy, r + w * 4, 200, 252)}${arc(cx, cy, r + w * 4, 264, 304)}${arc(cx, cy, r + w * 4, 316, 336)}"/></g>`;

let uid = 0;
const ART = {
  printer: (id) => [250, 160, `
    <defs><clipPath id="${id}c"><path d="M-60-900H310V70H-60Z"/></clipPath></defs>
    ${burst(125, 70, 96, 9)}
    <g class="body">
      ${print('M34 78L48 52H202L216 78Z', 'kraft')}
      <g clip-path="url(#${id}c)"><g class="feed"></g></g>
      ${print(box(8, 70, 234, 82, 10), 'kraft')}
      <path class="ln s" d="M34 70H216"/>
      ${flat(box(26, 118, 130, 16, 3), 'ink')}
      ${flat(box(176, 90, 46, 18, 4), 'red')}
      <circle class="led" cx="186" cy="126" r="5"/><circle class="f-ink" cx="204" cy="126" r="5"/>
      <path class="ln t" d="M28 90H120M28 100H98"/>
    </g>`],
  phone: (id) => [250, 186, `
    ${burst(125, 70, 104, 9)}
    <path class="ln cord" d="M30 74c-26 8-26 24-8 26s16 16-2 18-16 18 2 20 16 14 0 18"/>
    <g class="body">
      ${print('M22 170L42 88Q46 74 62 74H188Q204 74 208 88L228 170Q229 178 220 178H30Q21 178 22 170Z', 'blue')}
      ${flat('M70 74L76 54H98L100 74Z', 'ink')}${flat('M150 74L152 54H174L180 74Z', 'ink')}
      ${flat(box(86, 86, 78, 24, 3), 'paper')}<text class="lcd caller" x="125" y="103" text-anchor="middle"></text>
      ${[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => flat(box(84 + c * 29, 118 + r * 18, 24, 12, 2), 'paper'))).join('')}
      ${flat(box(46, 146, 26, 20, 3), 'red')}
      <path class="ln t" d="M184 122H204M186 134H207M189 146H210"/>
    </g>
    <g class="handset">${print('M10 66Q6 22 54 18H196Q244 22 240 66Q240 74 232 74H190Q183 74 183 67Q182 52 168 52H82Q68 52 67 67Q67 74 60 74H18Q10 74 10 66Z', 'blue')}
      <path class="ln t" d="M24 62H54M196 62H226"/></g>`],
  laptop: (id) => [350, 236, `
    ${burst(175, 60, 150, 11)}
    <g class="body">
      ${print(box(40, 6, 270, 196, 12), 'kraft')}
      ${flat(box(54, 20, 242, 164, 3), 'paper')}
      <g class="calm"><text class="lcd big" x="175" y="98" text-anchor="middle">Inbox</text><text class="lcd" x="175" y="120" text-anchor="middle">nothing new</text></g>
      <g class="windows"></g>
      ${print('M8 202H342L330 222Q327 228 319 228H31Q23 228 20 222Z', 'kraft')}
      ${flat('M140 202H210L206 211H144Z', 'ink')}
    </g>`],
  mobile: (id) => [136, 236, `
    <defs><clipPath id="${id}c"><path d="${box(18, 18, 100, 196, 9)}"/></clipPath></defs>
    ${burst(68, 50, 74, 8)}
    <g class="body">
      ${print(box(8, 6, 120, 222, 19), 'ink')}
      <path class="f-paper" d="${box(18, 18, 100, 196, 9)}"/>
      <g clip-path="url(#${id}c)">
        <text class="lcd clock" x="68" y="76" text-anchor="middle"></text>
        <path class="ln t" d="M46 92H90"/>
        <g class="cards"></g>
      </g>
      <path class="f-ink" d="${box(50, 23, 36, 8, 4)}"/>
    </g>`],
  pager: (id) => [150, 96, `
    <defs><clipPath id="${id}c"><path d="${box(20, 24, 104, 30, 3)}"/></clipPath></defs>
    ${burst(75, 40, 72, 8)}
    <g class="body">
      ${print(box(6, 10, 134, 78, 13), 'red')}
      ${flat(box(20, 24, 104, 30, 3), 'kraft')}
      <g clip-path="url(#${id}c)"><text class="lcd scroll" x="28" y="45">- - - -</text></g>
      ${flat(box(20, 64, 30, 13, 3), 'paper')}${flat(box(58, 64, 30, 13, 3), 'paper')}
      <circle class="led" cx="112" cy="70" r="7"/>
    </g>`],
  watch: (id) => [116, 190, `
    ${burst(58, 70, 62, 7)}
    ${print('M20 184L34 150H82L96 184Z', 'kraft')}
    <g class="body">
      ${print('M32 54L37 8Q38 4 43 4H73Q78 4 79 8L84 54Z', 'red')}
      ${print('M32 122L37 164Q38 168 43 168H73Q78 168 79 164L84 122Z', 'red')}
      ${flat(box(101, 78, 9, 20, 3), 'kraft')}
      ${print(box(12, 42, 90, 92, 24), 'ink')}
      <path class="f-paper" d="${box(22, 52, 70, 72, 15)}"/>
      <text class="lcd count" x="57" y="97" text-anchor="middle"></text>
      <text class="lcd tiny" x="57" y="114" text-anchor="middle"></text>
    </g>`],
};

/* ---------- small DOM helpers ---------- */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') el.textContent = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids);
  return el;
}
function s(tag, attrs = {}, text) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}
/** Put text in an SVG <text>, cut with "…" so it never runs past `max` units. */
function fit(el, text, max) {
  el.textContent = text;
  let cut = text;
  while (cut.length > 1 && el.getComputedTextLength() > max) {
    cut = cut.slice(0, -1);
    el.textContent = `${cut.trimEnd()}…`;
  }
}
/** Break text into at most `rows` lines of about `chars` characters. */
function wrap(text, chars, rows) {
  const out = [''];
  for (const word of text.split(/\s+/)) {
    for (let w = word; w; ) {
      const line = out[out.length - 1];
      const next = line ? `${line} ${w}` : w;
      if (next.length <= chars) { out[out.length - 1] = next; break; }
      if (!line) { out[out.length - 1] = w.slice(0, chars); w = w.slice(chars); if (w) out.push(''); } else out.push('');
    }
  }
  if (out.length > rows) { out.length = rows; out[rows - 1] = `${out[rows - 1].slice(0, chars - 1)}…`; }
  return out;
}

/* ---------- sound: synthesised, off until asked for ---------- */
function makeSound() {
  let ctx, out, hiss, on = false;
  const start = () => {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const squash = ctx.createDynamicsCompressor();
    out = ctx.createGain();
    out.gain.value = 0;
    out.connect(squash).connect(ctx.destination);
    hiss = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  };
  const tone = (type, freq, at, len, vol) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.setValueAtTime(vol, t + len * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
  };
  const noise = (at, len, freq, vol) => {
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime + at;
    n.buffer = hiss; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 3; g.gain.value = vol;
    n.connect(f).connect(g).connect(out); n.start(t); n.stop(t + len);
  };
  const voices = {
    phone: () => { for (let i = 0; i < 16; i++) { tone('triangle', i % 2 ? 1180 : 940, i * 0.05, 0.09, 0.2); } },
    mobile: () => { tone('sawtooth', 88, 0, 0.16, 0.22); tone('sawtooth', 88, 0.22, 0.2, 0.22); },
    laptop: () => { tone('sine', 660, 0, 0.12, 0.2); tone('sine', 990, 0.09, 0.22, 0.2); },
    pager: () => { for (let i = 0; i < 3; i++) tone('square', 2100, i * 0.13, 0.07, 0.07); },
    watch: () => { tone('sine', 1560, 0, 0.05, 0.16); tone('sine', 1560, 0.1, 0.05, 0.16); },
    printer: () => { for (let i = 0; i < 5; i++) noise(i * 0.045, 0.028, 1500 + (i % 3) * 700, 0.5); },
  };
  return {
    get on() { return on; },
    set(v) { on = v; if (on) { start(); ctx.resume(); } else if (ctx) out.gain.value = 0; },
    open() { if (on) { out.gain.cancelScheduledValues(0); out.gain.setValueAtTime(0.7, ctx.currentTime); } },
    play(name) { if (on) voices[name](); },
    // Every voice hangs off one gain, so cutting it is silence in the same instant.
    cut() { if (ctx) { out.gain.cancelScheduledValues(0); out.gain.setValueAtTime(0, ctx.currentTime); const dead = out; setTimeout(() => dead.gain && (dead.gain.value = 0), 30); } },
  };
}

/* ---------- the demo ---------- */
export function mountDemo(root, { pageHref = '/app', pageLabel = 'Get your page' } = {}) {
  const id = `kf${++uid}`;
  const sound = makeSound();
  const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let timers = [], clock = 0, startedAt = 0, alerts = 0, lit = new Set(), level = 'kerfuffle', state = 'idle', from = '', body = '';

  /* scene */
  let idle = root.querySelector('.demo-idle');
  if (!idle) { idle = h('div', { class: 'demo-idle' }, h('h1', { text: 'Every channel. At once.' })); root.append(idle); }
  const flood = h('div', { class: 'demo-flood', 'aria-hidden': 'true' });
  flood.innerHTML = `<svg viewBox="-300 -300 600 600"><g class="flood-arcs">${[70, 130, 190, 250, 310, 370].map((r, i) => {
    const o = i * 47;
    return `<path d="${arc(0, 0, r, o, o + 70)}${arc(0, 0, r, o + 92, o + 190)}${arc(0, 0, r, o + 208, o + 262)}${arc(0, 0, r, o + 284, o + 342)}"/>`;
  }).join('')}<circle r="26"/></g></svg>`;

  const shout = h('p', { class: 'demo-shout' });
  const meta = { who: h('span'), level: h('span'), count: h('span', { class: 'num' }), time: h('span', { class: 'num' }) };
  const live = h('div', { class: 'demo-live', 'aria-hidden': 'true' }, h('p', { class: 'demo-meta' }, meta.who, meta.level, meta.count, meta.time), h('div', { class: 'demo-shoutbox' }, shout));
  const tally = h('p', { class: 'demo-tally' });
  const again = h('button', { type: 'button', class: 'btn demo-again', text: 'Again' });
  const quiet = h('div', { class: 'demo-quiet' }, h('p', { class: 'demo-hush', text: 'Quiet.' }), tally,
    h('div', { class: 'demo-after' }, h('a', { class: 'btn btn-main', href: pageHref, text: pageLabel }), again));

  const desk = h('div', { class: 'demo-desk', 'aria-hidden': 'true' });
  const dev = {};
  for (const name of ['phone', 'laptop', 'mobile', 'pager', 'watch', 'printer']) {
    const [w, ht, art] = ART[name](`${id}${name}`);
    const holder = h('div', { class: `dev dev-${name}` });
    holder.innerHTML = `<svg viewBox="0 0 ${w} ${ht}">${art}</svg>`; // fixed artwork above, never visitor text
    dev[name] = holder;
    desk.append(holder);
  }
  const $ = (name, sel) => dev[name].querySelector(sel);

  /* console */
  const fromIn = h('input', { id: `${id}f`, class: 'demo-in', maxlength: '40', autocomplete: 'off', value: 'Sam' });
  const bodyIn = h('input', { id: `${id}b`, class: 'demo-in', maxlength: '120', autocomplete: 'off', value: 'Did you leave the oven on?' });
  const levels = h('fieldset', { class: 'demo-levels' }, h('legend', { text: 'Loudness' }),
    h('div', {}, ...LEVELS.map((l) => h('label', {}, h('input', { type: 'radio', name: `${id}l`, value: l, checked: l === level }), h('span', { class: `w-${l}`, text: l })))));
  const go = h('button', { type: 'submit', class: 'demo-go', text: 'Set it off' });
  const form = h('form', { class: 'demo-form', novalidate: '' },
    h('div', { class: 'demo-f demo-from' }, h('label', { for: `${id}f`, text: 'From' }), fromIn),
    h('div', { class: 'demo-f demo-body' }, h('label', { for: `${id}b`, text: 'Message' }), bodyIn), levels, go);
  const got = h('button', { type: 'button', class: 'demo-got' }, h('b', { text: 'Got it' }), h('span', { text: 'one tap stops everything' }));
  const note = h('p', { class: 'demo-note' }, h('b', { text: 'Demo' }), h('span', {}, 'Nothing leaves your browser.', h('i', { text: ' Slightly dramatised.' })));
  const mute = h('button', { type: 'button', class: 'demo-sound', 'aria-pressed': 'false', text: 'Sound off' });
  const say = h('p', { class: 'sr', role: 'status' });
  const panel = h('div', { class: 'demo-console' }, h('div', { class: 'demo-bar' }, note, mute), h('div', { class: 'demo-slot' }, form, got), say);

  root.classList.add('demo');
  root.append(flood, live, quiet, desk, panel);

  /* ---- devices ---- */
  const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  function reset() {
    lit = new Set(); alerts = 0;
    for (const d of Object.values(dev)) d.classList.remove('on');
    $('printer', '.feed').replaceChildren(); paper = 0;
    $('laptop', '.windows').replaceChildren();
    $('mobile', '.cards').replaceChildren();
    $('mobile', '.clock').textContent = now();
    $('pager', '.scroll').textContent = '- - - -';
    $('phone', '.caller').textContent = 'on hook';
    $('watch', '.count').textContent = '0'; $('watch', '.tiny').textContent = 'alerts';
  }

  let paper = 0;
  const LINE = 15;
  function feed() {
    const g = $('printer', '.feed');
    if (!g.childNodes.length) g.append(s('path', { class: 'f-paper ln', d: '' }), s('path', { class: 'perf', d: '' }), s('g', { class: 'lines' }));
    const [sheet, perf, lines] = g.childNodes;
    const rows = [`FROM ${from}`.toUpperCase(), ...wrap(body, 19, 4), ''];
    const text = rows[paper % rows.length];
    paper += 1;
    const t = s('text', { class: `lcd ${paper % rows.length === 1 ? 'strong' : ''}`, x: 62 });
    lines.append(t);
    fit(t, text, 126);
    if (lines.childNodes.length > 60) lines.firstChild.remove();
    const n = lines.childNodes.length;
    [...lines.childNodes].forEach((row, i) => row.setAttribute('y', 66 - (n - 1 - i) * LINE));
    const tall = Math.min(paper, 62) * LINE + 6;
    sheet.setAttribute('d', `M44 ${74 - tall}H206V80H44Z`);
    perf.setAttribute('d', `M52 ${80 - tall}V80M198 ${80 - tall}V80`);
  }
  function popup() {
    const g = $('laptop', '.windows'), n = g.childNodes.length;
    if (n >= 14) g.firstChild.remove();
    // First one centred, the rest pile up around it and off the edge of the lid.
    const spots = [[88, 58], [40, 26], [128, 92], [20, 104], [150, 14], [66, 130], [170, 66], [-14, 52], [104, 2], [184, 118], [10, -8], [120, 46], [60, 80], [160, -14]];
    const [x, y] = spots[(alerts + n) % spots.length === 0 && n === 0 ? 0 : n % spots.length];
    const win = s('g', { transform: `translate(${x} ${y})` }), inner = s('g', { class: 'pop' });
    inner.innerHTML = `<path class="f-ink" d="M6 6H186V84H6Z"/><path class="f-paper ln" d="M0 0H180V78H0Z"/><path class="f-${['blue', 'red', 'ink'][n % 3]} ln" d="M0 0H180V20H0Z"/><path class="ln t lite" d="M162 6L170 14M170 6L162 14"/>`;
    win.append(inner); g.append(win);
    const title = s('text', { class: `lcd ${n % 3 === 1 ? '' : 'lite'}`, x: 8, y: 15 });
    inner.append(title); fit(title, `New message from ${from}`, 146);
    wrap(body, 23, 3).forEach((line, i) => { const t = s('text', { class: 'lcd mid', x: 8, y: 38 + i * 15 }); inner.append(t); fit(t, line, 164); });
  }
  function card() {
    const g = $('mobile', '.cards');
    [...g.childNodes].forEach((c, i, all) => c.setAttribute('transform', `translate(0 ${(all.length - i) * 42})`));
    const c = s('g', {}), inner = s('g', { class: 'pop' });
    inner.innerHTML = `<path class="${g.childNodes.length % 2 ? 'f-paper' : 'f-kraft'} ln s" d="${box(23, 38, 90, 37, 6)}"/>`;
    c.append(inner); g.append(c);
    const a = s('text', { class: 'lcd strong', x: 30, y: 53 }), b = s('text', { class: 'lcd', x: 30, y: 67 });
    inner.append(a, b); fit(a, from, 76); fit(b, body, 76);
    if (g.childNodes.length > 5) g.firstChild.remove();
  }
  const hit = {
    printer: () => { feed(); feed(); },
    phone: () => fit($('phone', '.caller'), from, 70),
    laptop: popup,
    mobile: card,
    pager: () => { $('pager', '.scroll').textContent = `${from}: ${body}   `.repeat(3).toUpperCase(); },
    watch: () => fit($('watch', '.tiny'), from, 60),
  };
  function alert(name) {
    if (state !== 'live') return;
    if (!lit.has(name)) { lit.add(name); dev[name].classList.add('on'); }
    alerts += 1;
    hit[name]();
    sound.play(name);
    $('watch', '.count').textContent = String(alerts);
    meta.count.textContent = `${alerts} ${alerts === 1 ? 'alert' : 'alerts'}`;
    if (!calmMotion.matches && level === 'kerfuffle') shout.animate([{ transform: `rotate(${(alerts % 2 ? -1 : 1) * 1.6}deg) scale(1.035)` }, { transform: 'none' }], { duration: 160, easing: 'steps(3)' });
  }

  /* ---- timeline ---- */
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  function repeat(name, every, stopAfter = Infinity) {
    let left = stopAfter;
    const tick = () => { alert(name); if (--left > 0 && state === 'live') later(tick, every); };
    tick();
  }
  function run() {
    if (level === 'nudge') return later(() => alert('mobile'), 150);
    if (level === 'fuss') {
      return ORDER.forEach((name, i) => later(() => {
        if (i) dev[ORDER[i - 1]].classList.remove('on');
        repeat(name, { printer: 190, laptop: 500, mobile: 600 }[name] || 700, { printer: 6, laptop: 2, mobile: 2 }[name] || 2);
      }, 200 + i * 1700));
    }
    const pace = { mobile: 760, laptop: 430, watch: 1100, phone: 1700, pager: 1300, printer: 200 };
    ORDER.forEach((name, i) => later(() => repeat(name, pace[name]), 60 + i * 130));
    // Nobody is tortured for ever: after half a minute the devices stop adding, and wait.
    later(() => { timers.forEach(clearTimeout); timers = []; }, 30000);
  }

  function setState(next) {
    state = next;
    root.dataset.state = next;
    root.dataset.level = level;
    form.inert = next === 'live'; got.inert = next !== 'live'; quiet.inert = next !== 'quiet'; idle.inert = next !== 'idle';
    idle.toggleAttribute('aria-hidden', next !== 'idle');
    if (next !== 'idle') idle.setAttribute('aria-hidden', 'true');
  }
  /** Largest type that fits the message in the space it has. */
  function sizeShout() {
    const area = shout.parentElement, W = area.clientWidth, H = area.clientHeight;
    const search = (breaks) => {
      shout.style.overflowWrap = breaks;
      let lo = 18, hi = 420;
      while (hi - lo > 1) {
        const mid = (lo + hi) / 2;
        shout.style.fontSize = `${mid}px`;
        if (shout.scrollWidth <= W && shout.scrollHeight <= H) lo = mid; else hi = mid;
      }
      return lo;
    };
    let size = search('normal');
    if (size < 40) size = search('anywhere'); // one enormous word: better split than tiny
    shout.style.fontSize = `${size}px`;
  }
  const seconds = () => ((performance.now() - startedAt) / 1000).toFixed(1);

  function start() {
    from = fromIn.value.trim() || 'Someone';
    body = bodyIn.value.trim() || 'Look at this. Now.';
    reset();
    shout.textContent = body;
    meta.who.textContent = `From ${from}`; meta.level.textContent = level; meta.count.textContent = '0 alerts';
    const at = go.getBoundingClientRect(), r = root.getBoundingClientRect();
    flood.style.setProperty('--x', `${at.left + at.width / 2 - r.left}px`);
    flood.style.setProperty('--y', `${at.top + at.height / 2 - r.top}px`);
    setState('live');
    sizeShout();
    startedAt = performance.now();
    sound.open();
    say.textContent = `${level} started. The devices are going off. Press Got it to stop them.`;
    got.focus({ preventScroll: true });
    if (at.top < 0 || r.top < 0 || r.bottom > innerHeight) root.scrollIntoView({ block: 'end' });
    run();
    const tick = () => { if (state !== 'live') return; meta.time.textContent = `${seconds()} s`; clock = requestAnimationFrame(tick); };
    tick();
  }
  function stop() {
    if (state !== 'live' || performance.now() - startedAt < GUARD_MS) return;
    sound.cut();
    timers.forEach(clearTimeout); timers = [];
    cancelAnimationFrame(clock);
    const n = lit.size, took = seconds();
    for (const d of Object.values(dev)) d.classList.remove('on');
    setState('quiet');
    const parts = [`${n} ${n === 1 ? 'channel' : 'channels'}`, `${alerts} ${alerts === 1 ? 'alert' : 'alerts'}`, `${took} seconds`, 'one tap'];
    tally.replaceChildren(...parts.map((p) => h('span', { text: p })));
    say.textContent = `Quiet. ${parts.join(', ')}.`;
    again.focus({ preventScroll: true });
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); if (state !== 'live') start(); });
  got.addEventListener('click', stop);
  again.addEventListener('click', () => { if (performance.now() - startedAt > GUARD_MS) { reset(); setState('idle'); bodyIn.focus({ preventScroll: true }); bodyIn.select(); } });
  levels.addEventListener('change', (e) => { level = e.target.value; root.dataset.level = level; });
  mute.addEventListener('click', () => {
    try { sound.set(!sound.on); } catch (e) { mute.textContent = 'No sound: this browser blocked it'; mute.disabled = true; return; }
    mute.setAttribute('aria-pressed', String(sound.on));
    mute.textContent = sound.on ? 'Sound on' : 'Sound off';
    if (state === 'live') sound.open();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') stop(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) sound.cut(); else if (state === 'live') sound.open(); });
  new ResizeObserver(() => { if (state === 'live') sizeShout(); }).observe(root);

  reset();
  setState('idle');
  return { start, stop, set: (o) => { if (o.from) fromIn.value = o.from; if (o.body) bodyIn.value = o.body; if (o.level) levels.querySelector(`[value=${o.level}]`).click(); } };
}
