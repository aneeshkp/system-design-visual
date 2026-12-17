/* Animation engine for "System design, animated".
   Topics live in topics.js. A scene is a list of nodes, links and steps.
   Step actions run in order. Packets (go, ret, no) and waits run one after
   another; prefix an action with "&" to run it alongside the one before.
   State actions (on, off, sub, label, bad, ok, hl, clear, dim, link, unlink)
   apply when reached and are replayed instantly when you jump between steps. */
{
const NS = 'http://www.w3.org/2000/svg';
const W = 340;
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const TRANSIENT = new Set(['go', 'ret', 'no', 'pulse', 'wait']);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mk = (tag, attrs, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ease = t => t < .5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;

class Stage {
  constructor(host, scene, opts) {
    this.sc = scene; this.o = opts || {}; this.i = -1; this.tok = 0; this.playing = false;
    this.N = scene.steps.length;
    const box = document.createElement('div');
    box.className = 'stage';
    box.innerHTML = '<div class="cap" aria-live="polite"></div><div class="bar"><i></i></div>' +
      '<div class="ctl"><button class="play" type="button">Play</button><button type="button" data-a="back" aria-label="Previous step">Back</button>' +
      '<button type="button" data-a="next" aria-label="Next step">Next</button><span class="sp"></span><button type="button" data-a="restart">Restart</button></div>';
    host.appendChild(box);
    this.box = box;
    this.svg = mk('svg', { viewBox: `0 0 ${W} ${scene.h || 240}`, role: 'img', 'aria-label': scene.alt || 'Animated diagram' });
    box.insertBefore(this.svg, box.firstChild);
    this.cap = box.querySelector('.cap');
    this.barI = box.querySelector('.bar i');
    this.pBtn = box.querySelector('.play');
    this.gL = mk('g', {}, this.svg); this.gZ = mk('g', {}, this.svg);
    this.gL2 = mk('g', {}, this.svg); this.gN = mk('g', {}, this.svg); this.gP = mk('g', {}, this.svg);
    this.svg.insertBefore(this.gZ, this.gL);
    this.nodes = {}; this.links = {};
    for (const n of scene.nodes) this.addNode(n);
    for (const l of scene.links || []) this.addLink(l[0], l[1], l[2] === 'hidden');
    this.pBtn.onclick = () => this.playing ? this.pause() : this.play();
    box.querySelector('[data-a=next]').onclick = () => { this.pause(); if (this.i < this.N - 1) this.show(this.i + 1, true, ++this.tok); };
    box.querySelector('[data-a=back]').onclick = () => { this.pause(); if (this.i > 0) this.show(this.i - 1, true, ++this.tok); };
    box.querySelector('[data-a=restart]').onclick = () => { this.pause(); this.show(0, true, ++this.tok); };
    this.reset();
    this.cap.innerHTML = '<b>Ready</b>' + esc(scene.intro || 'Press Play to watch, or Next to go one step at a time.');
  }
  addNode(n) {
    const kind = n.kind || 'box';
    const w = n.w || (kind === 'zone' ? 160 : 84), h = n.h || (kind === 'zone' ? 100 : (kind === 'tag' ? 28 : 46));
    const g = mk('g', { class: 'n ' + kind }, kind === 'zone' ? this.gZ : this.gN);
    const x = n.x - w / 2, y = n.y - h / 2;
    if (kind === 'db') {
      const r = 7;
      mk('path', { class: 'sh', d: `M${x},${y + r} a${w / 2},${r} 0 0 1 ${w},0 v${h - 2 * r} a${w / 2},${r} 0 0 1 ${-w},0 z` }, g);
      mk('path', { class: 'fold', d: `M${x},${y + r} a${w / 2},${r} 0 0 0 ${w},0` }, g);
    } else if (kind === 'doc') {
      const f = 10;
      mk('path', { class: 'sh', d: `M${x},${y} h${w - f} l${f},${f} v${h - f} h${-w} z` }, g);
      mk('path', { class: 'fold', d: `M${x + w - f},${y} v${f} h${f}` }, g);
    } else {
      const rx = kind === 'user' || kind === 'tag' ? h / 2 : kind === 'pod' ? 7 : 10;
      mk('rect', { x, y, width: w, height: h, rx }, g);
    }
    const l = mk('text', { class: 'l', 'text-anchor': kind === 'zone' ? 'start' : 'middle' }, g);
    const s = mk('text', { class: 's', 'text-anchor': 'middle', x: n.x }, g);
    if (kind === 'zone') { l.setAttribute('x', x + 10); l.setAttribute('y', y + 18); l.setAttribute('class', 'l z'); }
    else l.setAttribute('x', n.x);
    this.nodes[n.id] = { g, l, s, n, w, h, kind, x: n.x, y: n.y };
  }
  addLink(a, b, hidden) {
    const A = this.nodes[a], B = this.nodes[b];
    if (!A || !B) return null;
    const k = [a, b].sort().join('|');
    if (!this.links[k]) this.links[k] = { el: mk('line', { class: 'lk', x1: A.x, y1: A.y, x2: B.x, y2: B.y }, this.gL), base: !hidden };
    return this.links[k];
  }
  setText(nd, label, sub) {
    nd.label = label; nd.sub = sub;
    if (nd.kind === 'zone') { nd.l.textContent = label; return; }
    const two = !!sub;
    nd.l.textContent = label; nd.s.textContent = sub || '';
    nd.l.setAttribute('y', nd.y + (two ? -3 : 5));
    nd.s.setAttribute('y', nd.y + 14);
    for (const t of [nd.l, nd.s]) {
      t.removeAttribute('textLength'); t.removeAttribute('lengthAdjust');
      try { const len = t.getComputedTextLength(); if (len > nd.w - 10) { t.setAttribute('textLength', nd.w - 10); t.setAttribute('lengthAdjust', 'spacingAndGlyphs'); } } catch (e) {}
    }
  }
  reset() {
    for (const id in this.nodes) {
      const nd = this.nodes[id];
      nd.g.setAttribute('class', 'n ' + nd.kind + (nd.n.hidden ? ' off' : ''));
      this.setText(nd, nd.n.label, nd.n.sub);
    }
    for (const k in this.links) this.links[k].el.setAttribute('class', 'lk' + (this.links[k].base ? '' : ' off'));
    this.gP.textContent = '';
  }
  cls(id, add, rm) {
    const nd = this.nodes[id]; if (!nd) return;
    const c = nd.g.classList;
    for (const r of rm || []) c.remove(r);
    if (add) c.add(add);
  }
  apply(a) {
    const [op, p, q] = a;
    switch (op) {
      case 'on': this.cls(p, null, ['off']); break;
      case 'off': this.cls(p, 'off'); break;
      case 'sub': this.setText(this.nodes[p], this.nodes[p].label, q); break;
      case 'label': this.setText(this.nodes[p], q, this.nodes[p].sub); break;
      case 'bad': this.cls(p, 'bad', ['ok', 'hl']); break;
      case 'ok': this.cls(p, 'ok', ['bad', 'hl']); break;
      case 'hl': this.cls(p, 'hl'); break;
      case 'dim': this.cls(p, 'dim'); break;
      case 'clear': this.cls(p, null, ['bad', 'ok', 'hl', 'dim']); break;
      case 'link': { const l = this.addLink(p, q, true); if (l) l.el.classList.remove('off'); break; }
      case 'hot': { const l = this.addLink(p, q, true); if (l) { l.el.classList.remove('off'); l.el.classList.add('hot'); } break; }
      case 'unlink': { const l = this.links[[p, q].sort().join('|')]; if (l) l.el.classList.add('off'); break; }
    }
  }
  packet(a, tok) {
    const [op, from, to, text] = a;
    const A = this.nodes[from], B = this.nodes[to];
    if (!A || !B) return Promise.resolve();
    const fast = RM.matches;
    const g = mk('g', { class: 'pk' + (op === 'ret' ? ' ret' : '') }, this.gP);
    const label = text || '';
    const pw = Math.max(22, label.length * 7.9 + 16);
    mk('rect', { x: -pw / 2, y: -12, width: pw, height: 24, rx: 12 }, g);
    const t = mk('text', { 'text-anchor': 'middle', y: 5 }, g); t.textContent = label;
    const dur = fast ? 1 : 950;
    const clamp = x => Math.min(W - pw / 2 - 2, Math.max(pw / 2 + 2, x));
    return new Promise(res => {
      const t0 = performance.now();
      const frame = now => {
        if (tok !== this.tok) { g.remove(); return res(); }
        const k = Math.min(1, (now - t0) / dur), e = ease(k);
        g.setAttribute('transform', `translate(${clamp(A.x + (B.x - A.x) * e)},${A.y + (B.y - A.y) * e})`);
        if (k < 1) return requestAnimationFrame(frame);
        if (op === 'no') {
          g.setAttribute('class', 'pk no');
          t.textContent = label ? label + ' ✕' : '✕';
          const nw = Math.max(22, t.textContent.length * 7.9 + 16);
          g.querySelector('rect').setAttribute('width', nw); g.querySelector('rect').setAttribute('x', -nw / 2);
          setTimeout(() => { g.remove(); res(); }, fast ? 300 : 650);
        } else { setTimeout(() => { g.remove(); res(); }, fast ? 0 : 120); }
      };
      requestAnimationFrame(frame);
    });
  }
  pulse(id, tok) {
    const nd = this.nodes[id]; if (!nd) return Promise.resolve();
    nd.g.classList.add('hl');
    return sleep(RM.matches ? 300 : 900).then(() => { if (tok === this.tok) nd.g.classList.remove('hl'); });
  }
  runOne(a, tok) {
    const op = a[0];
    if (op === 'wait') return sleep(RM.matches ? 0 : (a[1] || 600));
    if (op === 'pulse') return this.pulse(a[1], tok);
    return this.packet(a, tok);
  }
  async show(k, animate, tok) {
    this.i = k;
    this.reset();
    for (let s = 0; s < k; s++) for (const a of this.sc.steps[s].do || []) { const op = a[0].replace('&', ''); if (!TRANSIENT.has(op)) this.apply([op, ...a.slice(1)]); }
    const st = this.sc.steps[k];
    this.cap.innerHTML = `<b>${k + 1} of ${this.N}</b>` + esc(st.say);
    this.barI.style.width = ((k + 1) / this.N * 100) + '%';
    let batch = [];
    for (const raw of st.do || []) {
      if (tok !== this.tok) return false;
      const par = raw[0][0] === '&';
      const a = [raw[0].replace('&', ''), ...raw.slice(1)];
      if (!TRANSIENT.has(a[0])) { await Promise.all(batch); batch = []; if (tok !== this.tok) return false; this.apply(a); continue; }
      if (!animate) continue;
      if (!par) { await Promise.all(batch); batch = []; if (tok !== this.tok) return false; }
      batch.push(this.runOne(a, tok));
    }
    await Promise.all(batch);
    return tok === this.tok;
  }
  async play() {
    const tok = ++this.tok;
    this.playing = true; this.pBtn.textContent = 'Pause';
    while (this.playing && tok === this.tok) {
      if (this.i >= this.N - 1) {
        if (!this.o.loop) { if (this.i === this.N - 1 && !this.started) { this.i = -1; } else { break; } }
        else { await sleep(2200); if (tok !== this.tok) break; this.i = -1; }
      }
      this.started = true;
      const ok = await this.show(this.i + 1, true, tok);
      if (!ok) break;
      await sleep(RM.matches ? 2500 : 900 + this.sc.steps[this.i].say.length * 28);
    }
    if (tok === this.tok) { this.playing = false; this.pBtn.textContent = this.i >= this.N - 1 ? 'Replay' : 'Play'; this.started = false; }
  }
  pause() {
    if (this.playing) { this.playing = false; this.tok++; this.pBtn.textContent = 'Play'; this.started = false; }
  }
}
window.Stage = Stage;

/* ---------- page: chapter by chapter ---------- */
Stage.prototype.refit = function () { for (const id in this.nodes) { const nd = this.nodes[id]; this.setText(nd, nd.label, nd.sub); } };

const T = window.TOPICS || [], TR = window.TRACKS || [];
const REPO = 'https://github.com/aneeshkp/system-design-visual';
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const folder = (t, i) => `chapters/${pad(i + 1)}-${t.id}`;
/* Two ways to run: index.html routes on #hash; chapters/NN-id/index.html sets data-chapter
   and data-base on <html> so each chapter is its own static page with real links. */
const CH = document.documentElement.dataset.chapter || '';
const BASE = document.documentElement.dataset.base || '';
const L = id => {
  if (!CH) return '#' + id;
  const i = T.findIndex(x => x.id === id);
  return i >= 0 ? `${BASE}${folder(T[i], i)}/index.html` : `${BASE}index.html#${id}`;
};
const partOf = t => TR.findIndex(x => x.id === t.track);
const fmt = (x, d) => (x === Infinity || isNaN(x)) ? '–' : Number(x).toLocaleString('en-US', { maximumFractionDigits: d === undefined ? 1 : d });
window.fmt = fmt;

let hero = null;
if (window.HERO) hero = new Stage($('hero-stage'), window.HERO, { loop: true });

/* chapter list on the home view */
$('tracks').innerHTML = TR.map((tr, pi) => `<div><h3>Part ${pi + 1}: ${esc(tr.name)}</h3><ol>` +
  T.map((t, i) => t.track === tr.id ? `<li data-id="${t.id}"><a href="${L(t.id)}"><em>${i + 1}</em>${esc(t.title)}<span id="mk-${t.id}"></span></a></li>` : '').join('') +
  '</ol></div>').join('');

const main = $('topics');
const stages = {};
T.forEach((t, idx) => {
  const tr = TR[partOf(t)] || { name: '' };
  const sec = document.createElement('section');
  sec.className = 'topic band'; sec.id = t.id; sec.hidden = true;
  const prev = T[idx - 1], next = T[idx + 1];
  const formulas = t.formulas ? `<div class="formulas"><h3>Formulas to remember</h3>${t.formulas.map(f => `<div class="fx"><p class="f">${esc(f.f)}</p><p class="ex">${esc(f.ex)}</p></div>`).join('')}</div>` : '';
  const calc = t.calc ? `<div class="calc"><h3>Try the numbers</h3><div class="ins">${t.calc.inputs.map(x => `<label for="c-${t.id}-${x.k}">${esc(x.label)}<input id="c-${t.id}-${x.k}" type="number" inputmode="decimal" step="any" value="${x.v}"></label>`).join('')}</div><table class="outs"><tbody></tbody></table></div>` : '';
  sec.innerHTML = `<div class="wrap">
    <nav class="cbar"><a href="${L('home')}">All chapters</a><span>Chapter ${idx + 1} of ${T.length} · Part ${partOf(t) + 1}: ${esc(tr.name)}</span>
    <span class="pn">${prev ? `<a class="btn" href="${L(prev.id)}" aria-label="Previous chapter: ${esc(prev.title)}">Previous</a>` : ''}${next ? `<a class="btn pri" href="${L(next.id)}" aria-label="Next chapter: ${esc(next.title)}">Next</a>` : ''}</span></nav>
    <div class="grid"><div>
    <h2>${idx + 1}. ${esc(t.title)}</h2>
    <p class="lede">${esc(t.lede)}</p>
    <ul class="pts">${t.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
    ${formulas}${calc}
    <div class="angle"><h3>Interview angle</h3><p>${esc(t.interview)}</p></div>
    <div class="quiz"><h3>Quick check</h3>${t.quiz.map((q, qi) => `<fieldset data-q="${qi}"><legend>${esc(q.q)}</legend><div class="opts">${q.a.map((o, oi) => `<button type="button" data-o="${oi}">${esc(o)}</button>`).join('')}</div><p class="why" hidden></p></fieldset>`).join('')}</div>
    <div class="foot"><label><input type="checkbox" id="done-${t.id}"> Mark as studied</label>
    <a href="${REPO}/tree/main/${folder(t, idx)}">Notes and examples: ${folder(t, idx)}</a></div>
    </div><div class="sg"></div></div>
    <nav class="endnav">${prev ? `<a href="${L(prev.id)}"><small>Previous</small>${idx}. ${esc(prev.title)}</a>` : '<span></span>'}${next ? `<a class="nx" href="${L(next.id)}"><small>Next</small>${idx + 2}. ${esc(next.title)}</a>` : `<a class="nx" href="${L('cheat-sheet')}"><small>Finished</small>Formula cheat sheet</a>`}</nav>
    </div>`;
  main.appendChild(sec);
  stages[t.id] = new Stage(sec.querySelector('.sg'), t.scene, {});

  sec.querySelectorAll('fieldset').forEach(fs => {
    const qi = +fs.dataset.q, q = t.quiz[qi];
    const pick = oi => {
      fs.querySelectorAll('button').forEach(b => b.classList.remove('right', 'wrong'));
      fs.querySelector(`[data-o="${oi}"]`).classList.add(oi === q.c ? 'right' : 'wrong');
      if (oi !== q.c) fs.querySelector(`[data-o="${q.c}"]`).classList.add('right');
      const why = fs.querySelector('.why'); why.hidden = false;
      why.textContent = (oi === q.c ? 'Right. ' : 'Not quite. ') + q.why;
      store.set(`sd:q:${t.id}:${qi}`, String(oi));
    };
    fs.querySelectorAll('button').forEach(b => b.onclick = () => pick(+b.dataset.o));
    const saved = store.get(`sd:q:${t.id}:${qi}`);
    if (saved !== null && q.a[+saved] !== undefined) pick(+saved);
  });

  if (t.calc) {
    const tb = sec.querySelector('.outs tbody');
    const run = () => {
      const v = {};
      for (const x of t.calc.inputs) { const el = $(`c-${t.id}-${x.k}`); v[x.k] = parseFloat(el.value); if (isNaN(v[x.k])) v[x.k] = 0; store.set(`sd:c:${t.id}:${x.k}`, el.value); }
      let rows = [];
      try { rows = t.calc.run(v); } catch (e) { rows = [['Check the inputs', '']]; }
      tb.innerHTML = rows.map(r => `<tr${r[2] ? ' class="key"' : ''}><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join('');
    };
    for (const x of t.calc.inputs) {
      const el = $(`c-${t.id}-${x.k}`);
      const saved = store.get(`sd:c:${t.id}:${x.k}`);
      if (saved !== null && saved !== '') el.value = saved;
      el.addEventListener('input', run);
    }
    run();
  }

  const cb = $('done-' + t.id);
  cb.checked = store.get('sd:done:' + t.id) === '1';
  cb.onchange = () => { store.set('sd:done:' + t.id, cb.checked ? '1' : '0'); progress(); };
});

/* formula cheat sheet built from every chapter */
$('cheat').innerHTML = T.filter(t => t.formulas).map(t => `<div class="cs"><h3><a href="${L(t.id)}">${T.indexOf(t) + 1}. ${esc(t.title)}</a></h3>${t.formulas.map(f => `<div class="fx"><p class="f">${esc(f.f)}</p><p class="ex">${esc(f.ex)}</p></div>`).join('')}</div>`).join('');

function progress() {
  let n = 0;
  T.forEach(t => { const d = store.get('sd:done:' + t.id) === '1'; if (d) n++; const m = $('mk-' + t.id); if (m) m.textContent = d ? 'studied' : ''; });
  $('prog').textContent = `${n} of ${T.length}`;
  const last = store.get('sd:last');
  const lt = T.find(t => t.id === last);
  const go = $('go');
  if (lt) { go.href = L(lt.id); go.textContent = `Continue: chapter ${T.indexOf(lt) + 1}, ${lt.title}`; }
  else if (T[0]) { go.href = L(T[0].id); go.textContent = 'Start chapter 1'; }
}
progress();

$('next-list').innerHTML = (window.NEXT || []).map(x => `<li>${esc(x)}</li>`).join('');

$('find').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  let any = false;
  T.forEach(t => {
    const hay = [t.title, t.lede, t.id, ...t.points, t.interview, ...(t.formulas || []).map(f => f.f)].join(' ').toLowerCase();
    const hit = !q || q.split(/\s+/).every(w => hay.includes(w));
    if (hit) any = true;
    document.querySelector(`#tracks li[data-id="${t.id}"]`).classList.toggle('hide', !hit);
  });
  $('nores').style.display = any ? 'none' : 'inline';
});

/* views: #home (default), #cheat-sheet, or a chapter id */
let current = null;
function route() {
  const h = CH || decodeURIComponent(location.hash.slice(1));
  const t = T.find(x => x.id === h);
  for (const id in stages) if (stages[id].playing) stages[id].pause();
  if (hero && hero.playing) hero.pause();
  document.querySelectorAll('.topic').forEach(s => { s.hidden = true; });
  $('home').hidden = !!t || h === 'cheat-sheet';
  $('sheet').hidden = h !== 'cheat-sheet';
  if (t) {
    const sec = $(t.id); sec.hidden = false;
    const st = stages[t.id]; st.refit(); st.auto = false;
    store.set('sd:last', t.id);
    document.title = `${T.indexOf(t) + 1}. ${t.title} · System design, animated`;
    current = st;
  } else {
    document.title = h === 'cheat-sheet' ? 'Formula cheat sheet · System design, animated' : 'System design, animated';
    current = h === 'cheat-sheet' ? null : hero;
    if (hero) hero.auto = false;
    progress();
  }
  window.scrollTo(0, 0);
  watch();
}
addEventListener('hashchange', route);
addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  const idx = T.findIndex(x => x.id === (CH || decodeURIComponent(location.hash.slice(1))));
  if (idx < 0) return;
  if (e.key === 'ArrowRight' && T[idx + 1]) location.href = L(T[idx + 1].id);
  if (e.key === 'ArrowLeft' && T[idx - 1]) location.href = L(T[idx - 1].id);
});

/* play the visible diagram when at least half of it is on screen, pause when it leaves */
let io = null;
function watch() {
  if (io) io.disconnect();
  if (!current || !('IntersectionObserver' in window)) return;
  const st = current;
  io = new IntersectionObserver(es => {
    for (const e of es) {
      if (e.isIntersecting && e.intersectionRatio >= .5) { if (!RM.matches && !st.auto) { st.auto = true; st.play(); } }
      else if (st.playing) { st.pause(); st.auto = st.i >= st.N - 1; }
    }
  }, { threshold: [0, .5] });
  io.observe(st.box);
}
route();
}
