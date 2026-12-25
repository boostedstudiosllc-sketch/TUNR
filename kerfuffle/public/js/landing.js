import { mountDemo } from './demo.js';

mountDemo(document.getElementById('demo'), { pageHref: '/app?ref=landing' });

/* The loudness score: five channels as five lines, time left to right, cut by "Got it". */
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs, text) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  return el;
};
const LEVELS = [
  { name: 'nudge', line: 'First channel only. Once.', hits: [[0, 0]] },
  { name: 'fuss', line: 'One channel after another, a minute apart, until “Got it”.', hits: [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]] },
  { name: 'kerfuffle', line: 'Every channel at once. Then once more after five minutes, if they still have not said “Got it”.', hits: [0, 1, 2, 3, 4].flatMap((c) => [[c, 0], [c, 5]]) },
];
const GOT = 3.5, X = (min) => 26 + min * 62, Y = (ch) => 22 + ch * 26;

document.getElementById('score').append(...LEVELS.map(({ name, line, hits }) => {
  const row = document.createElement('article');
  const text = document.createElement('div');
  const title = document.createElement('h3');
  title.className = `w-${name}`;
  title.textContent = name;
  const p = document.createElement('p');
  p.textContent = line;
  text.append(title, p);
  const sent = hits.filter(([, t]) => t < GOT).length;
  const svg = s('svg', { viewBox: '0 0 370 172', role: 'img', 'aria-label': `${name}: ${sent} sent${hits.length > sent ? `, ${hits.length - sent} cancelled by Got it` : ''}` });
  for (let c = 0; c < 5; c++) svg.append(s('path', { class: 'wire', d: `M8 ${Y(c)}H362` }));
  svg.append(s('path', { class: 'got', d: `M${X(GOT)} 6V142` }));
  for (const [c, t] of hits) svg.append(s('circle', { class: t < GOT ? 'hit' : 'miss', cx: X(t), cy: Y(c), r: 9.5 }));
  for (const t of [0, 1, 2, 5]) svg.append(s('text', { x: X(t), y: 162, 'text-anchor': 'middle' }, t ? `${t} min` : 'now'));
  svg.append(s('text', { class: 'gottext', x: X(GOT), y: 162, 'text-anchor': 'middle' }, 'Got it'));
  row.append(text, svg);
  return row;
}));
