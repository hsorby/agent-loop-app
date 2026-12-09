// Unit tests for hive.js (the hive): node --test tests/hive.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../hive.js');

const ag = (name, state = 'working', tokens = null, extra = {}) =>
  ({ name, state, running: true, ...(tokens == null ? {} : { week_tokens: { total: tokens } }), ...extra });
const AGENTS = [ag('LOOP', 'working', 9e6, { loop: true }), ag('HIGH-a', 'working', 2.5e7), ag('HIGH-b', 'blocked', 4e6, { items: ['Q-0001'] }),
  ag('MED-c', 'stalled', 3e5, { running: false }), ag('LOW-d', 'working', 1e6), ag('IMPLEMENT-e', 'working', 1.2e7), ag('cam-session', 'working', 2e5),
  ag('MED-f', 'working', 5e4, { running: false })];
const MSGS = {
  messages: [
    { at: '2026-11-23T01:00:00Z', from: 'LOOP', to: 'HIGH-a', text: 'first' },
    { at: '2026-11-23T02:00:00Z', from: 'HIGH-a', to: 'LOOP', text: 'second' },
    { at: '2026-11-23T03:00:00Z', from: 'LOOP', to: 'HIGH-a', text: 'third' },
    { at: '2026-11-23T04:00:00Z', from: 'ghost-agent', to: 'IMPLEMENT-e', text: 'from a session not in the status' }],
  pairs: [{ a: 'HIGH-a', b: 'LOOP', count: 3, last: '2026-11-23T03:00:00Z' },
    { a: 'IMPLEMENT-e', b: 'ghost-agent', count: 1, last: '2026-11-23T04:00:00Z' },
    { a: 'HIGH-a', b: 'IMPLEMENT-e', count: 6, last: '2026-11-23T04:00:00Z' },
    { a: 'LOW-d', b: 'cam-session', count: 2, last: '2026-11-23T04:00:00Z' },
    { a: 'LOOP', b: 'LOOP', count: 2, last: '2026-11-23T04:00:00Z' }],          // never a path to itself
};
const many = (n) => [...AGENTS, ...Array.from({ length: n }, (_, i) => ag(`MED-x${i}`, ['working', 'blocked', 'stalled'][i % 3], (i + 1) * 7e5))];
const inBox = (p, b, pad = 0) => p.x > b.x0 - pad && p.x < b.x0 + b.w + pad && p.y > b.y0 - pad && p.y < b.y0 + b.h + pad;
const apart = (a, b, by = 0) => a.x0 + a.w + by <= b.x0 || b.x0 + b.w + by <= a.x0 || a.y0 + a.h + by <= b.y0 || b.y0 + b.h + by <= a.y0;
const along = (pts, step = 0.25) => pts.slice(1).flatMap((b, k) => {
  const a = pts[k], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
  return Array.from({ length: n + 1 }, (_, m) => ({ x: a.x + (b.x - a.x) * m / n, y: a.y + (b.y - a.y) * m / n }));
});
const r2 = (v) => Math.round(v * 100) / 100;
// The drawing of each cluster's cluster, in the clusters' order: [{mood, body}].
const drawnClusters = (svg) => svg.split('<g class="glows"')[0].split(/<g class="cluster(?: royal)? /).slice(1)
  .map((s) => ({ mood: s.slice(0, s.indexOf('"')), body: s.slice(s.indexOf('>') + 1) }));

test('roles set the lit cells: IMPLEMENT and each priority their own colour; LOOP is the queen', () => {
  assert.deepEqual(AGENTS.map((a) => H.roleOf(a)), ['loop', 'high', 'high', 'med', 'low', 'implement', 'med', 'med']);
  assert.equal(H.roleOf({ name: 'git-projects-2b' }), 'med');           // no priority stored, none in the name
  assert.equal(H.roleOf({ name: 'IMPLEMENTER' }), 'med');               // the prefix, with its dash
  assert.equal(new Set(['high', 'med', 'low', 'implement'].map((r) => H.LIGHTS[r])).size, 4);
  // IMPLEMENT is blue and ranks after LOOP, before the priorities.
  assert.equal(H.LIGHTS.implement, '#3f8fe0');
  assert.deepEqual(H.ROLE_ORDER, ['loop', 'implement', 'high', 'med', 'low']);
  const big = H.layout([{ name: 'IMPLEMENT-a', state: 'working', running: true }, { name: 'HIGH-b', state: 'working', running: true },
    { name: 'HIGH-c', state: 'blocked', running: true }, { name: 'IMPLEMENT-d', state: 'blocked', running: true }]);
  assert.deepEqual(big.clusters.map((h) => h.name), ['IMPLEMENT-d', 'IMPLEMENT-a', 'HIGH-c', 'HIGH-b']);   // by role, then mood
  const L = H.layout(AGENTS);
  assert.deepEqual(L.clusters.filter((h) => h.kind === 'queen').map((h) => h.name), ['LOOP']);
  const svg = H.svg(AGENTS);
  for (const r of ['high', 'low', 'implement']) assert.match(svg, new RegExp(`class="glow" data-role="${r}"[^>]*fill="${H.LIGHTS[r]}"`));
  // Only cam-session (no priority: med) glows amber: the two stalled MED clusters are dark.
  assert.equal((svg.match(/class="glow" data-role="med"/g) || []).length, L.clusters.find((h) => h.name === 'cam-session').lights.length);
  const lit = drawnClusters(svg);
  L.clusters.forEach((h, i) => {
    if (h.kind !== 'home') return;
    assert.ok(h.lights.length >= 1 && h.lights.every((c) => h.cells.includes(c)), `${h.name}'s lit cells are its own`);
    assert.ok(lit[i].body.includes(`fill="${h.mood === 'quiet' ? '#6d665e' : H.LIGHTS[h.role]}"`), `${h.name}'s lit cells are in its role's colour, or off`);
  });
});

test('a stored priority beats the name and the status row; it sets the colour, the size and the order', () => {
  try {
    assert.equal(H.priorityOf({ name: 'cam-session', priority: 'low' }), 'low');      // the status row's
    H.setPriorities({ 'HIGH-a': { priority: 'low' }, 'cam-session': { priority: 'high' } });
    assert.equal(H.roleOf({ name: 'HIGH-a' }), 'low');
    assert.equal(H.roleOf({ name: 'cam-session', priority: 'low' }), 'high');
    assert.equal(H.sizeOf({ name: 'cam-session' }), 'large');
    assert.equal(H.sizeOf({ name: 'HIGH-a' }), 'small');
    assert.equal(H.roleOf({ name: 'IMPLEMENT-e' }), 'implement');                    // a role, whatever its priority
    const names = ['HIGH-a', 'cam-session', 'IMPLEMENT-e', 'MED-c'].sort((a, b) => H.roleRank({ name: a }) - H.roleRank({ name: b }));
    assert.deepEqual(names, ['IMPLEMENT-e', 'cam-session', 'MED-c', 'HIGH-a']);
  } finally {
    H.setPriorities({});
  }
});

test('one cluster per session on the comb, its climb down from under the bough; clusters never overlap or share a cell', () => {
  for (const n of [0, 5, 12]) {
    const L = H.layout(many(n), { messages: MSGS });
    const homes = L.clusters.filter((h) => h.kind === 'home');
    assert.equal(new Set(homes.map((h) => h.x)).size, homes.length, 'one column each');
    assert.ok(L.roof < L.bough && L.bough < L.foot && L.foot < L.surface && L.surface < L.height, 'bough, comb, air and meadow, from the top down');
    for (const h of homes) {
      assert.ok(h.climb[0].y > L.bough && h.climb[0].y < h.home.y0 && Math.abs(h.climb[0].x - h.x) < 1e-9, `${h.name} starts under the bough`);
      assert.ok(inBox(h.climb.at(-1), h.home, 0.01), `${h.name} ends in its cluster`);
      assert.ok(h.home.x0 >= L.comb.x0 && h.home.x0 + h.home.w <= L.comb.x1 && h.home.y0 > L.bough && h.home.y0 + h.home.h < L.gallery, `${h.name} is on the comb`);
      for (const o of homes) {
        if (o === h) continue;
        assert.ok(apart(h.home, o.home, 1), `${h.name} overlaps ${o.name}`);
        for (const p of along(h.climb)) assert.ok(!inBox(p, o.home, 1.75), `${h.name}'s climb passes ${o.name}`);
      }
    }
    const cells = L.clusters.flatMap((h) => h.cells.map((c) => `${c.i},${c.j}`));
    assert.equal(new Set(cells).size, cells.length, 'no cell belongs to two sessions');
    for (const h of L.clusters) assert.ok(h.cells.length >= 1 && h.cells.every((c) => inBox(c, h.home, 0.01)), `${h.name}'s cells are in its box`);
  }
});

test('the comb hangs from the bough over the meadow; without agents there is no hive', () => {
  const L = H.layout(AGENTS), svg = H.svg(AGENTS);
  assert.equal((svg.match(/<path class="comb"/g) || []).length, 1);
  const plain = /<path class="comb" d="([^"]*)"/.exec(svg)[1].split('M').length - 1;
  assert.ok(plain > 200, `${plain} empty cells round the clusters`);
  // The bough's underside is one run of blocks, from left of the comb to the drawing's right edge, or to opts.boughTo.
  const under = (s) => [...s.matchAll(/<rect x="(-?\d+)" y="(\d+)" width="(\d+)" height="1" fill="#523621"\/>/g)].map((m) => m.slice(1).map(Number));
  const [[x, y, w]] = under(svg);
  assert.ok(x >= 0 && x < L.comb.x0 && y === L.bough - 1 && x + w === L.width, `${x} ${y} ${w}`);
  const [[x2, , w2]] = under(H.parts(AGENTS, { boughTo: 300 }).body);
  assert.equal(x2 + w2, 300);
  const none = H.svg([]);
  assert.doesNotMatch(none, /class="comb"|#523621|class="cluster/);
  assert.match(none, /<svg/);
});

test('LOOP is the queen, in her chamber in the middle of the comb, with her court walking round her', () => {
  const L = H.layout(AGENTS), q = L.clusters[0];
  assert.deepEqual([q.name, q.kind, q.bees], ['LOOP', 'queen', H.BEES.queen]);
  assert.equal(q.home.cx, (L.comb.x0 + L.comb.x1) / 2);
  assert.equal(q.home.cx, L.patch.cx, 'over the middle of the flower patch');
  assert.ok(q.home.y0 > L.bough && q.home.y0 + q.home.h < L.gallery);
  for (const o of L.clusters.slice(1)) assert.ok(apart(q.home, o.home), `the chamber overlaps ${o.name}`);
  for (let t = 0; t < 30; t += 1.3) assert.ok(inBox(H.beeAt(q, 2, t), q.home), 'her court stays in the chamber');
  const svg = H.svg(AGENTS);
  assert.equal((svg.match(/<g class="queen"/g) || []).length, 1);
  assert.match(svg, /<g class="cluster royal working">/);
  const as = (state) => drawnClusters(H.svg(AGENTS.map((a) => (a.name === 'LOOP' ? { ...a, state } : a))))[0];
  assert.match(as('blocked').body, /class="caps".*class="sealed"/, 'blocked: the queen sealed in');
  assert.doesNotMatch(as('blocked').body, /<g class="queen"/);
  assert.match(as('stalled').body, /^<path [^>]*fill="#3d3a36"/, 'stalled: her chamber dark');
  assert.doesNotMatch(as('stalled').body, /<g class="queen"|class="bee"/, 'and empty');
});

test('cluster size follows tokens since the weekly reset (area as tokens, width as sqrt); small ones stay visible', () => {
  const L = H.layout(AGENTS);
  const by = new Map(L.clusters.map((h) => [h.name, h]));
  const w = (n) => by.get(n).home.w;
  assert.ok(w('HIGH-a') > w('IMPLEMENT-e') && w('IMPLEMENT-e') > w('HIGH-b') && w('HIGH-b') > w('cam-session'));
  assert.ok(w('HIGH-a') >= 15 && w('MED-f') >= 7, `${w('HIGH-a')} ${w('MED-f')}`);
  assert.ok(w('LOW-d') > w('MED-f'), 'a low-priority session with more tokens has the bigger cluster');
  assert.ok(by.get('HIGH-a').cells.length > 2 * by.get('MED-f').cells.length, 'and more cells');
  assert.equal(by.get('HIGH-a').tokens, 2.5e7);
  const none = H.layout([ag('HIGH-z'), ag('LOW-z')]).clusters;                // no token figures: one middle size
  assert.equal(none[0].home.w, none[1].home.w);
  assert.equal(none[0].tokens, null);
});

test('blocked: capped, its bee sealed in and none flying; working: bees flying; stalled or stopped: dark and empty', () => {
  const L = H.layout(AGENTS);
  const by = new Map(L.clusters.map((h) => [h.name, h]));
  assert.ok(by.get('HIGH-b').capped && by.get('HIGH-b').bees === 0);
  assert.ok(!by.get('HIGH-a').capped && by.get('HIGH-a').bees === H.BEES.large);
  assert.deepEqual(['HIGH-a', 'cam-session', 'LOW-d'].map((n) => by.get(n).bees), [5, 4, 2], 'more bees for a higher priority');
  for (const n of ['MED-c', 'MED-f']) assert.ok(by.get(n).mood === 'quiet' && by.get(n).bees === 0);
  const svg = H.svg(AGENTS);
  assert.equal((svg.match(/class="bee"/g) || []).length, L.clusters.reduce((s, h) => s + h.bees, 0));
  const drawn = drawnClusters(svg);
  assert.deepEqual(drawn.map((c) => c.mood), L.clusters.map((h) => h.mood), 'one cluster per cluster, classed by its mood');
  L.clusters.forEach((h, i) => {
    const g = drawn[i].body;
    assert.equal(/class="caps"/.test(g) && /class="sealed"/.test(g), h.mood === 'blocked', `${h.name}: caps and a sealed bee only when blocked`);
    assert.equal(/^<path [^>]*fill="#3d3a36"/.test(g), h.mood === 'quiet', `${h.name}: dark cells only when quiet`);
  });
  for (const name of ['MED-c', 'MED-f']) {                  // nothing but its honey in a dark cluster's cells
    const g = drawn[L.clusters.findIndex((h) => h.name === name)].body.replace(/<circle[^>]*r="0\.(74|2)"[^>]*>/g, '');
    assert.equal((g.match(/<(path|ellipse|circle)/g) || []).length, 2, `${name}: its cells and its unlit cells, no more`);
  }
  // A capped cluster keeps its role's lit cells; a dark one has none lit.
  assert.equal((svg.match(/class="glow"/g) || []).length, L.clusters.filter((h) => h.mood !== 'quiet').reduce((s, h) => s + h.lights.length, 0));
  assert.doesNotMatch(H.svg(AGENTS.filter((a) => a.state !== 'blocked')), /class="caps"|class="sealed"/);
  // The sealed bee is bigger for a higher priority.
  const size = (name) => +/class="sealed"[^>]*scale\(([\d.]+)\)/.exec(H.svg([ag(name, 'blocked')]))[1];
  assert.ok(size('HIGH-z') > size('MED-z') && size('MED-z') > size('LOW-z'));
});

test('every cluster looks different, and the same name always looks the same', () => {
  assert.deepEqual(H.design('HIGH-a'), H.design('HIGH-a'));
  assert.equal(H.svg(AGENTS, { t: 2, messages: MSGS }), H.svg(AGENTS, { t: 2, messages: MSGS }));
  const ds = Array.from({ length: 40 }, (_, i) => H.design(`agent-${i}`));
  assert.ok(new Set(ds.map((d) => d.shape)).size >= 4, 'shapes vary');
  assert.ok(new Set(ds.flatMap((d) => d.contents)).size >= 5, 'contents vary');
  assert.ok(new Set(ds.map((d) => d.lights)).size >= 3, 'number of lit cells varies');
  assert.ok(new Set(ds.map((d) => JSON.stringify([d.shape, d.contents, d.lights, d.dh, d.lean]))).size >= 30, 'nearly all distinct');
  const one = H.layout([ag('HIGH-a')]).clusters[0].design;                    // independent of who else is there
  assert.deepEqual(one, H.layout(AGENTS).clusters.find((h) => h.name === 'HIGH-a').design);
});

test('trails: one per pair that messaged; between clusters through the gallery below them, with LOOP along under the bough to the queen', () => {
  const L = H.layout(AGENTS, { messages: MSGS });
  const ghost = L.clusters.find((h) => h.name === 'ghost-agent');
  assert.ok(ghost && ghost.mood === 'quiet' && ghost.agent.ghost && ghost.kind === 'home');
  assert.equal(L.paths.length, 4);
  const toLoop = L.paths.find((x) => x.b === 'LOOP');
  assert.deepEqual([toLoop.count, toLoop.ab, toLoop.ba, toLoop.bees], [3, 1, 2, 3]);
  assert.deepEqual(toLoop.msgs.map((m) => m.text), ['third', 'second', 'first']);
  const A = L.clusters.find((h) => h.name === 'HIGH-a'), queen = L.clusters[0];
  assert.ok(inBox(toLoop.trail[0], A.home) && toLoop.toQueen);
  assert.ok(inBox(toLoop.trail.at(-1), queen.home), 'ends in the queen\'s chamber');
  assert.ok(Math.abs(Math.min(...toLoop.trail.map((p) => p.y)) - (L.bough + 1.5)) < 1e-9, 'by way of the band under the bough');
  const homes = L.clusters.filter((h) => h.kind === 'home');
  for (const p of along(toLoop.trail)) {
    for (const o of homes) if (o !== A) assert.ok(!inBox(p, o.home, 0.5), `the trail to LOOP cuts through ${o.name}`);
  }
  for (const pa of L.paths.filter((x) => !x.toQueen)) {
    const a = homes.find((h) => h.name === pa.a), b = homes.find((h) => h.name === pa.b);
    assert.ok(inBox(pa.trail[0], a.home) && inBox(pa.trail.at(-1), b.home), `${pa.a}-${pa.b} joins the two clusters`);
    assert.ok(Math.max(...pa.trail.map((p) => p.y)) > L.gallery, 'by way of the gallery');
    for (const p of along(pa.trail)) {
      assert.ok(p.y > L.bough && p.y + pa.w / 2 < L.foot && p.x > L.comb.x0 && p.x < L.comb.x1, 'on the comb');
      for (const o of [...homes, queen]) if (o !== a && o !== b) assert.ok(!inBox(p, o.home, pa.w / 2 + 0.5), `${pa.a}-${pa.b} cuts through ${o.name}`);
    }
  }
  const svg = H.svg(AGENTS, { messages: MSGS });
  assert.equal((svg.match(/data-k="path"/g) || []).length, 4);
  // Each trail is drawn as wide as its messages make it, LOOP's in a colour of their own.
  const drawn = [...svg.matchAll(/<polyline class="trail"[^>]*stroke="(#\w+)" stroke-width="([\d.]+)"/g)].map((m) => [m[1], +m[2]]);
  assert.deepEqual(drawn.map((d) => d[1]), L.paths.map((pa) => r2(pa.w)));
  assert.equal(new Set(drawn.map((d) => d[0])).size, 2);
  const royal = drawn[L.paths.indexOf(toLoop)][0];
  L.paths.forEach((pa, i) => assert.equal(drawn[i][0] === royal, pa.toQueen, `${pa.a}-${pa.b}`));
  assert.equal((svg.match(/class="bee" data-p=/g) || []).length, 3 + 1 + 6 + 2);
  assert.doesNotMatch(H.svg(AGENTS, { messages: MSGS, mini: true }), /data-k=/);
});

test('trail width: one block for one message, growing as sqrt, at most three', () => {
  assert.equal(H.pathWidth(1), 1);
  for (let n = 1; n < 60; n++) assert.ok(H.pathWidth(n + 1) >= H.pathWidth(n));
  assert.equal(H.pathWidth(1000), 3);
});

test('each cluster holds honey, a tap target of its own inside the cluster; the cluster is another', () => {
  const L = H.layout(AGENTS);
  const svg = H.svg(AGENTS);
  L.clusters.forEach((h, i) => {
    assert.match(svg, new RegExp(`<g data-k="cluster" data-i="${i}">`));
    if (h.kind !== 'home') return;
    assert.ok(inBox({ x: h.honey.x0 + h.honey.w / 2, y: h.honey.y0 + h.honey.h / 2 }, h.home), `${h.name}'s honey is in its cluster`);
    assert.ok(h.store.length >= 1 && h.store.every((c) => h.cells.includes(c) && !h.lights.includes(c)), `${h.name}'s honey cells are its own, and not lit`);
    assert.match(svg, new RegExp(`<rect data-k="honey" data-i="${i}"`));
  });
  assert.ok(svg.indexOf('data-k="honey"') > svg.lastIndexOf('data-k="cluster"'), 'the honey is above the cluster, so hovering it picks the honey');
});

test('a working session\'s bees fly from its cluster down to the flower patch and back; bees face their way, never upside down', () => {
  assert.ok(H.SCALE <= 1.2);
  const L = H.layout(AGENTS), cl = L.clusters.find((h) => h.name === 'HIGH-a');
  const pts = cl.trail, end = pts.at(-1);
  assert.ok(inBox(pts[0], cl.home), 'from its cluster');
  assert.ok(end.y > L.foot && end.y < L.surface && end.x > L.patch.x0 && end.x < L.patch.x0 + L.patch.w, 'to the patch, over the meadow');
  assert.equal(cl.speed, H.FLY);
  assert.ok(H.FLY > H.SPEED, 'flying is faster than walking');
  for (let t = 0; t < 20; t += 0.37) {
    for (let k = 0; k < cl.bees; k++) {
      const p = H.beeAt(cl, k, t);
      const near = pts.slice(1).some((b, i) => {
        const a = pts[i], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
        return Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy) < 1e-9;
      });
      assert.ok(near, 'on its trail');
    }
  }
  // Out and back at its speed: a walker at SPEED blocks a second, a flier at FLY.
  const line = { trail: [{ x: 0, y: 0 }, { x: 1000, y: 0 }], bees: 1 };
  assert.ok(Math.abs(H.beeAt(line, 0, 11).x - H.beeAt(line, 0, 10).x - H.SPEED) < 1e-6);
  assert.ok(Math.abs(H.beeAt({ ...line, speed: H.FLY }, 0, 11).x - H.beeAt({ ...line, speed: H.FLY }, 0, 10).x - H.FLY) < 1e-6);
  // Fliers have their wings up; the walkers on a trail and the queen's court have them folded.
  const M = H.layout(AGENTS, { messages: MSGS }), svg = H.svg(AGENTS, { messages: MSGS });
  const bees = [...svg.matchAll(/<g class="bee" data-(h|p)="(\d+)"[^>]*>(.*?)<\/g>/g)].map((m) => ({ on: m[1], i: +m[2], up: m[3].includes('rotate(-58') }));
  assert.ok(bees.length > 10 && bees.every((b) => b.up === (b.on === 'h' && M.clusters[b.i].kind === 'home')));
  const pose = (ang) => H.beePose({ x: 1, y: 2, ang });
  assert.match(pose(0), /rotate\(0\) scale\(1\.15 1\.15\)/);
  assert.match(pose(Math.PI), /rotate\(0\) scale\(-1\.15 1\.15\)/);      // heading left: mirrored, upright
  assert.match(pose(Math.PI / 2), /rotate\(90\) scale\(1\.15/);           // straight down
  assert.match(pose(-Math.PI / 2), /rotate\(-90\) scale\(1\.15/);         // straight up
});

test('the flowers on the meadow are the queued tasks: one each up to FLOWERS_FULL, in the colour of the session they are queued for', () => {
  assert.equal(H.FLOWERS_FULL, 15);
  const count = (food) => (H.svg(AGENTS, { food }).match(/<g class="flower"/g) || []).length;
  assert.deepEqual([null, {}, { total: 0, per_session: {} }, { total: 3 }, { total: 8 }, { total: 15 }, { total: 30 }].map(count), [0, 0, 0, 3, 8, 15, 15]);
  const food = { total: 6, per_session: { 'LOW-d': 2, 'HIGH-a': 3, 'not-in-the-hive': 1 } };
  const L = H.layout(AGENTS, { food });
  assert.deepEqual(L.flowers.map((fl) => [fl.for, fl.role]), [['HIGH-a', 'high'], ['HIGH-a', 'high'], ['HIGH-a', 'high'], ['LOW-d', 'low'], ['LOW-d', 'low'], ['not-in-the-hive', 'med']],
    'a session\'s flowers stand together');
  const xs = L.flowers.map((fl) => fl.x);
  assert.ok(xs.every((x, i) => x > L.patch.x0 && x < L.patch.x0 + L.patch.w && (!i || x >= xs[i - 1] + 3)), `in the patch, each its own 3 blocks ${xs}`);
  assert.ok(Math.abs((xs[0] + xs.at(-1)) / 2 - L.patch.cx) <= 2, 'the patch fills from its middle');
  const svg = H.svg(AGENTS, { food });
  for (const [name, role, n] of [['HIGH-a', 'high', 3], ['LOW-d', 'low', 2]]) {
    assert.equal((svg.match(new RegExp(`<g class="flower" data-for="${name}">(?:(?!</g>).)*fill="${H.LIGHTS[role]}"`, 'g')) || []).length, n, `${name}'s flowers in its colour`);
    // Its bees fly to its own flowers.
    const end = L.clusters.find((h) => h.name === name).trail.at(-1);
    assert.ok(L.flowers.some((fl) => fl.for === name && Math.abs(fl.x + 0.5 - end.x) < 1e-9 && end.y < L.surface - fl.stem), `${name}'s bees fly to its flowers`);
  }
  // A session with nothing queued still flies to the patch.
  const other = L.clusters.find((h) => h.name === 'IMPLEMENT-e').trail.at(-1);
  assert.ok(other.x > L.patch.x0 && other.x < L.patch.x0 + L.patch.w && other.y < L.surface);
  // A task queued for nobody named is a plain flower.
  assert.match(H.svg(AGENTS, { food: { total: 1 } }), /<g class="flower">(?:(?!<\/g>).)*fill="#fbfaf4"/);
  // More queued than fit: the flowers keep each session's share.
  const full = H.layout(AGENTS, { food: { total: 30, per_session: { 'HIGH-a': 20, 'LOW-d': 10 } } }).flowers;
  assert.deepEqual([full.filter((fl) => fl.for === 'HIGH-a').length, full.filter((fl) => fl.for === 'LOW-d').length], [10, 5]);
  // No LOOP in the status: no flowers drawn.
  assert.doesNotMatch(H.svg(AGENTS.slice(1), { food }), /class="flower"/);
  // The patch is part of LOOP's tap target.
  assert.match(svg, new RegExp(`<g data-k="cluster" data-i="0"><rect x="${L.patch.x0 - 1}" y="${r2(L.surface - 8)}"`));
});

test('asleep (the usage hold): a session\'s bees sit still on its own cells and z\'s rise from its cluster; a woken, working one flies', () => {
  const p = H.parts(AGENTS, { messages: MSGS, night: { woken: ['HIGH-a'] } }), L = p.L;
  const bees = [...p.body.matchAll(/<g class="bee" data-c="(\d+)" data-a="\d+"( data-still="1")? transform="translate\(([-\d.]+) ([-\d.]+)\)/g)]
    .map((m) => ({ cl: L.clusters[+m[1]], still: !!m[2], x: +m[3], y: +m[4] }));
  assert.equal(bees.length, L.clusters.reduce((s, h) => s + h.bees, 0));
  for (const b of bees) {
    assert.equal(b.still, b.cl.name !== 'HIGH-a', b.cl.name);
    if (b.still) assert.ok(b.cl.cells.some((c) => Math.hypot(c.x - b.x, c.y - b.y) < 0.02), `${b.cl.name}'s sleeping bee sits on one of its cells`);
  }
  assert.equal((p.body.match(/class="bee" data-p="\d+" data-a="\d+" data-still="1"/g) || []).length, 3 + 1 + 6 + 2, 'the trails\' bees stand still');
  const zz = [...p.zz.matchAll(/<g class="zz" data-c="(\d+)"[^>]*><text x="([-\d.]+)" y="([-\d.]+)"/g)];
  assert.deepEqual(zz.map((m) => L.clusters[+m[1]].name).sort(), L.clusters.map((h) => h.name).filter((n) => n !== 'HIGH-a').sort());
  for (const m of zz) assert.ok(inBox({ x: +m[2], y: +m[3] }, L.clusters[+m[1]].home, 0.01), 'from its cluster');
  assert.equal(H.parts(AGENTS).zz, '');
});

test('names are escaped and shortened; the mini hive has no text or tap targets', () => {
  const svg = H.svg([ag('<b>&"x')]);
  assert.ok(svg.includes('&lt;b&gt;&amp;&quot;x') && !svg.includes('<b>'));
  const long = H.layout([ag('MED-READ-Lung model CPAP calibration pipeline')]).clusters[0];
  assert.ok(H.label(long).endsWith('…') && H.label(long).length < long.name.length);
  assert.doesNotMatch(H.svg(AGENTS, { mini: true }), /<text|data-k=/);
  assert.equal(H.parts(AGENTS, { mini: true }).hits, '');
  const p = H.parts(AGENTS);
  assert.ok(!p.body.includes('data-k=') && p.hits.startsWith('<g class="hits"'), 'the tap targets come apart from the drawing, for the scene to lay over the tree\'s');
});

test('the maintainer is a guard bee under the cluster it works with, not a cluster, with no trails', () => {
  const B = 'maintenance';
  const agents = [...AGENTS, ag(B, 'working', 3e6)];
  const msgs = { ...MSGS, pairs: [...MSGS.pairs, { a: B, b: 'MED-c', count: 4, last: '2026-11-23T05:00:00Z' }] };
  const at = (where) => H.layout(agents, { messages: msgs, maintainer: { name: B, at: where, why: 'stuck dialog', since: '2026-11-23T05:00:00Z', source: 'said' } });
  const L = at('MED-c');
  assert.ok(!L.clusters.some((h) => h.name === B), 'no cluster');
  assert.ok(!L.paths.some((p) => p.a === B || p.b === B), 'no trails');
  const n = L.clusters.findIndex((h) => h.name === 'MED-c'), hm = L.clusters[n].home;
  assert.equal(L.guard.cluster, n);
  assert.equal(L.guard.x, L.clusters[n].x);
  assert.ok(L.guard.y - 2.3 * L.guard.k > hm.y0 + hm.h + 2.8 && L.guard.y + 0.9 * L.guard.k < L.foot, 'on the comb, clear below its name');
  for (const o of L.clusters) assert.ok(!inBox(L.guard, o.home), `not on ${o.name}'s cluster`);
  assert.equal(L.guard.agent.state, 'working', 'its status row, for the tap');
  assert.deepEqual([L.guard.at, L.guard.why, L.guard.source], ['MED-c', 'stuck dialog', 'said']);
  for (const where of ['LOOP', 'no-such-session']) {                    // at LOOP, or a session not in the hive: under the queen's chamber
    const M = at(where), q = M.clusters[M.guard.cluster];
    assert.equal(q.kind, 'queen');
    assert.ok(M.guard.x === M.patch.cx && M.guard.y > q.home.y0 + q.home.h && M.guard.y < M.foot);
  }
  assert.ok(H.layout(agents, { messages: msgs }).clusters.some((h) => h.name === B) && !H.layout(agents).guard, 'without usage.maintainer, a cluster like any other');
  const s = H.svg(agents, { messages: msgs, maintainer: { name: B, at: 'MED-c' } });
  assert.match(s, new RegExp(`<g class="guard" data-at="MED-c" data-x="${L.guard.x}" data-y="${r2(L.guard.y)}" `));
  assert.match(s, /data-k="guard"/);
  assert.doesNotMatch(H.svg(agents, { mini: true, maintainer: { name: B, at: 'MED-c' } }), /data-k="guard"/, 'no tap target in the mini hive');
  const wide = H.layout(many(40), { maintainer: { name: B, at: 'MED-x3' } });
  assert.ok(wide.guard.k > 1 && Math.abs(wide.guard.k - wide.width / 100) < 1e-9, 'it grows with the hive');
  for (const cl of wide.clusters.filter((h) => h.kind === 'home')) {
    const M = H.layout(many(40), { maintainer: { name: B, at: cl.name } });
    assert.ok(M.guard.y + 0.9 * M.guard.k < M.foot, `under ${cl.name}, still on the comb`);
  }
});

test('GOD (the badger session) is a hummingbird hovering left of the comb, not a cluster, with no trails; the drawing widens by its strip', () => {
  for (const G of ['GOD', 'god-agent-efficiency-profiling']) {
    const agents = [...AGENTS, ag(G, 'stalled', 7e6)];
    const msgs = { ...MSGS, pairs: [...MSGS.pairs, { a: G, b: 'LOOP', count: 2, last: '2026-11-23T05:00:00Z' }] };
    const L = H.layout(agents, { messages: msgs }), A = H.layout(AGENTS, { messages: MSGS });
    assert.ok(!L.clusters.some((h) => h.name === G), 'no cluster');
    assert.ok(!L.paths.some((p) => p.a === G || p.b === G), 'no trails');
    assert.equal(L.badger.agent.name, G, 'its status row, for the tap');
    assert.ok(L.pad > 0 && L.width === A.width + L.pad, 'the drawing widens by the strip');
    assert.equal(L.patch.cx, A.patch.cx + L.pad, 'everything else moves over');
    assert.equal(L.comb.x0, A.comb.x0 + L.pad, 'the comb with it');
    // The bird is 6.4 x 5.2 blocks before its scale: from -3 to 3.4 across, from -2.3 to 2.9 down.
    const b = L.badger;
    assert.ok(b.x - 3 * b.k > 2 && b.x + 3.4 * b.k < L.comb.x0, 'right of the height scale (x = 1), left of the comb');
    assert.ok(b.y - 2.3 * b.k > L.bough && b.y + 2.9 * b.k < L.foot, 'in the air beside the comb, below the bough');
    const s = H.svg(agents, { messages: msgs });
    assert.match(s, new RegExp(`<g class="badger" transform="translate\\(${r2(b.x)} ${r2(b.y)}\\) scale\\(${r2(b.k)}\\)">.*?fill="#2f9e6e"`), 'the bird, in its green');
    const hit = /<rect data-k="badger" x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"\/>/.exec(s).slice(1).map(Number);
    assert.ok(hit[0] <= b.x - 3 * b.k && hit[0] + hit[2] >= b.x + 3.4 * b.k && hit[1] <= b.y - 2.3 * b.k && hit[1] + hit[3] >= b.y + 2.9 * b.k, 'its tap target covers it');
    assert.doesNotMatch(H.svg(agents, { mini: true }), /data-k="badger"/, 'no tap target in the mini hive');
  }
  const A = H.layout(AGENTS);
  assert.ok(!A.badger && A.pad === 0, 'without GOD: no hummingbird, no strip');
  assert.ok(!H.isGod('Goddard') && !H.isGod('MED-god') && !H.isGod('badgers'), 'only badger, GOD or god-...');
  assert.ok(H.isGod('badger') && H.isGod('god-agent-efficiency-profiling'), 'its name since T-0445, and the old one');
});

test('the triage owl session is a spider on a web under the bough, right of the comb; not a cluster, with no trails; the drawing widens by its strip', () => {
  const O = 'issue-triage-owl';
  const agents = [...AGENTS, ag(O, 'working', 2e6), ag('GOD', 'stalled', 7e6)];
  const msgs = { ...MSGS, pairs: [...MSGS.pairs, { a: O, b: 'LOOP', count: 3, last: '2026-12-01T05:00:00Z' }] };
  const L = H.layout(agents, { messages: msgs }), A = H.layout([...AGENTS, ag('GOD', 'stalled', 7e6)], { messages: MSGS });
  assert.ok(!L.clusters.some((h) => h.name === O), 'no cluster');
  assert.ok(!L.paths.some((p) => p.a === O || p.b === O), 'no trails');
  assert.equal(L.owl.agent.name, O, 'its status row, for the tap');
  assert.equal(L.owl.y, L.bough, 'it hangs from the bough\'s underside');
  assert.ok(L.opad > 0 && L.width === A.width + L.opad, 'the drawing widens by the strip');
  assert.deepEqual([L.patch, L.comb], [A.patch, A.comb], 'nothing on the comb moves');
  // The web is 7.2 x 8.3 blocks before its scale: 3.6 either side of its threads' middle, 8.3 down from the bough.
  const w = L.owl;
  assert.ok(w.x - 3.6 * w.k > L.comb.x1 && w.x + 3.6 * w.k <= L.width, 'right of the comb');
  assert.ok(w.y + 8.3 * w.k < L.surface, 'clear of the meadow');
  const G = H.layout(agents, { messages: msgs, gap: 30 });
  assert.ok(G.owl.x + 3.6 * G.owl.k <= G.gap.x0 && G.gap.x1 === G.width, 'the tree\'s gap is to the web\'s right');
  assert.ok(L.badger.x < L.patch.cx && L.owl.x > L.patch.cx, 'hummingbird left, web right');
  const s = H.svg(agents, { messages: msgs });
  const web = new RegExp(`<g class="owl" transform="translate\\(${r2(w.x)} ${r2(w.y)}\\) scale\\(${r2(w.k)}\\)">(.*?)<g class="hits"`).exec(s);
  assert.ok(web, 'drawn at its place, after everything else in the drawing');
  assert.equal((web[1].match(/ Z"\/>/g) || []).length, 3, 'three rings');
  assert.match(web[1], /<ellipse [^>]*fill="#2a1f16"\/><circle [^>]*fill="#2a1f16"\/>/, 'the spider on its hub');
  assert.match(web[1], /fill="#fbf6e4"/, 'and its list of issues');
  // The bough runs over the web: its underside reaches the drawing's right edge.
  assert.match(s, new RegExp(`<rect x="\\d+" y="${L.bough - 1}" width="\\d+" height="1" fill="#523621"/>`));
  const hit = /<rect data-k="owl" x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"\/>/.exec(s).slice(1).map(Number);
  assert.ok(hit[0] <= w.x - 3.6 * w.k && hit[0] + hit[2] >= w.x + 3.6 * w.k && hit[1] <= w.y && hit[1] + hit[3] >= w.y + 8.3 * w.k, 'its tap target covers it');
  assert.doesNotMatch(H.svg(agents, { mini: true }), /data-k="owl"/, 'no tap target in the mini hive');
  assert.ok(!H.layout(AGENTS).owl && H.layout(AGENTS).opad === 0, 'without the owl session: no web, no strip');
  assert.ok(H.isOwl('owl') && H.isOwl('LOW-owl') && !H.isOwl('bowling') && !H.isOwl('MED-issues'), 'issue-triage... or the word owl');
});

test('godEntries: GOD\'s latest profile, its open questions and its other open content, newest first', () => {
  const it = (id, kind, from, title, status = 'open', created = '2026-11-27T10:00', category = kind === 'question' ? null : 'content') =>
    ({ id, kind, from: { name: from, job: null }, title, status, created, category });
  const items = [it('C-0025', 'review', 'GOD', 'Agent setup profile: tokens', 'open', '2026-11-27T15:02'),
    it('C-0040', 'review', 'GOD', 'Draft: shorter CLAUDE.md', 'open', '2026-11-27T15:33'),
    it('C-0010', 'review', 'GOD', 'Old profile', 'closed', '2026-11-20T09:00'),
    it('Q-0093', 'question', 'GOD', 'Apply the shorter files?', 'open', '2026-11-27T15:33'),
    it('Q-0090', 'question', 'GOD', 'Which findings?', 'answered'),
    it('Q-0094', 'question', 'god-agent-efficiency-profiling', 'From its session name', 'open', '2026-11-27T16:00'),
    it('R-0001', 'review', 'GOD', 'A PR profile', 'open', '2026-11-27T17:00', 'pr'),
    it('Q-0001', 'question', 'HIGH-a', 'Not GOD\'s')];
  const g = H.godEntries(items, 'god-agent-efficiency-profiling');
  assert.equal(g.profile.id, 'C-0025', 'the newest content titled profile, not a PR review');
  assert.deepEqual(g.questions.map((x) => x.id), ['Q-0094', 'Q-0093']);
  assert.deepEqual(g.open.map((x) => x.id), ['C-0040']);
  assert.equal(H.godEntries([it('C-0002', 'review', 'GOD', 'Notes')]).profile.id, 'C-0002', 'no profile: its newest content');
  assert.deepEqual(H.godEntries([]), { profile: null, questions: [], open: [] });
});

test('opts.gap leaves open meadow at the right, for the tree: nothing on the comb moves, the meadow widens', () => {
  const a = H.layout(AGENTS), b = H.layout(AGENTS, { gap: 14 });
  assert.equal(a.gap, null);
  assert.equal(b.width, a.width + 14);
  assert.deepEqual([b.patch, b.comb], [a.patch, a.comb]);
  assert.deepEqual(b.clusters.map((h) => h.home), a.clusters.map((h) => h.home));
  assert.deepEqual(b.gap, { x0: a.width, x1: a.width + 14, cx: a.width + 7 });
  assert.ok(b.gap.x0 >= b.comb.x1 && b.gap.x1 <= b.width, 'the gap is clear of the comb');
});

test('a "!" on the corner of the cluster of a session idle with work', () => {
  const agents = AGENTS.map((a) => (a.name === 'LOW-d' ? { ...a, state: 'stalled', idle_with_work: ['T-0001'] } : a));
  const p = H.parts(agents), n = p.L.clusters.findIndex((h) => h.name === 'LOW-d'), hm = p.L.clusters[n].home;
  const bangs = [...p.alerts.matchAll(/<g class="idlebang" data-c="(\d+)"[^>]*><circle cx="([-\d.]+)" cy="([-\d.]+)"/g)];
  assert.deepEqual(bangs.map((m) => [+m[1], +m[2], +m[3]]), [[n, hm.x0 + hm.w, hm.y0]]);
  assert.match(p.hits, new RegExp(`<g data-k="cluster" data-i="${n}"><rect x=`), 'a tap on it opens the cluster');
  assert.equal(H.parts(AGENTS).alerts, '', 'none without idle_with_work');
});
