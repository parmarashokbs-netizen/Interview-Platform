import { api } from '../api.js';
import { formatDate, h, heading, score } from '../dom.js';

const HEIGHT = 240;
const EDGE = { top: 16, right: 20, bottom: 30, left: 30 };

function svg(tag, props, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(props)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}

/** Overall scores in order, 0 to 10. Point at, tap or tab to a dot to see which interview it is. */
function lineChart(interviews, signal) {
  const chart = svg('svg', { height: HEIGHT, role: 'group', 'aria-label': 'Overall score of each interview, oldest first' });
  const tip = h('div', { class: 'tip', hidden: true });
  const box = h('div', { class: 'chart' }, chart, tip);

  const draw = () => {
    const width = box.clientWidth;
    if (!width) return;
    chart.setAttribute('width', width);
    const inner = width - EDGE.left - EDGE.right;
    const x = (i) => EDGE.left + (interviews.length === 1 ? inner / 2 : (inner * i) / (interviews.length - 1));
    const y = (value) => EDGE.top + (HEIGHT - EDGE.top - EDGE.bottom) * (1 - value / 10);
    const label = (i, anchor) => svg('text', { x: x(i), y: HEIGHT - 8, 'text-anchor': anchor }, formatDate(interviews[i].endedAt));
    const last = interviews.length - 1;

    chart.replaceChildren(
      ...[0, 5, 10].flatMap((v) => [svg('line', { class: 'grid', x1: EDGE.left, x2: width - EDGE.right, y1: y(v), y2: y(v) }), svg('text', { x: EDGE.left - 8, y: y(v) + 4, 'text-anchor': 'end' }, String(v))]),
      svg('polyline', { points: interviews.map((p, i) => `${x(i)},${y(p.overallScore)}`).join(' ') }),
      ...interviews.map((p, i) => {
        const text = `${score(p.overallScore)} out of 10. ${p.role}, ${p.difficulty}, ${formatDate(p.endedAt)}`;
        const show = () => {
          tip.textContent = text;
          tip.hidden = false;
          tip.style.left = `${Math.min(Math.max(x(i), 110), width - 110)}px`;
          tip.style.top = `${y(p.overallScore)}px`;
          tip.classList.toggle('below', p.overallScore > 6);
        };
        const dot = svg('a', { href: `/interviews/${p.id}`, 'aria-label': text }, svg('circle', { class: 'hit', cx: x(i), cy: y(p.overallScore), r: 16 }), svg('circle', { cx: x(i), cy: y(p.overallScore), r: 5 }));
        for (const name of ['pointerenter', 'focus']) dot.addEventListener(name, show);
        for (const name of ['pointerleave', 'blur']) dot.addEventListener(name, () => (tip.hidden = true));
        return dot;
      }),
      ...(last ? [label(0, 'start'), label(last, 'end')] : [label(0, 'middle')]),
    );
  };
  const resize = new ResizeObserver(draw);
  resize.observe(box);
  signal.addEventListener('abort', () => resize.disconnect());
  return box;
}

const table = (heads, rows) =>
  h('details', {}, h('summary', {}, 'Show as a table'), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((t) => h('th', {}, t)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))))));

export async function progress({ signal }) {
  const { topics, interviews } = await api('GET', '/analytics/me');
  if (!interviews.length) {
    return h('section', { class: 'narrow' }, heading('Your progress', 'Finish an interview, and your scores show up here.'), h('a', { class: 'button primary', href: '/interview' }, 'Start an interview'));
  }
  const byTime = [...interviews].sort((a, b) => new Date(a.endedAt) - new Date(b.endedAt));
  const weakest = [...topics].sort((a, b) => a.averageScore - b.averageScore);
  return h(
    'section',
    {},
    heading('Your progress', weakest.length > 1 && `Your weakest topic is ${weakest[0].topic}, with ${score(weakest[0].averageScore)} out of 10.`),
    h('h2', {}, 'Score of each interview'),
    lineChart(byTime, signal),
    table(['Date', 'Role', 'Level', 'Score'], byTime.map((i) => [formatDate(i.endedAt), i.role, i.difficulty, score(i.overallScore)])),
    h('h2', {}, 'Average by topic, weakest first'),
    h(
      'ul',
      { class: 'bars' },
      weakest.map((t) => {
        const bar = h('span', { class: 'bar' });
        bar.style.width = `${t.averageScore * 10}%`;
        return h('li', {}, h('span', {}, t.topic, h('small', {}, t.questions === 1 ? '1 question' : `${t.questions} questions`)), h('span', { class: 'track' }, bar), h('b', {}, score(t.averageScore)));
      }),
    ),
  );
}
