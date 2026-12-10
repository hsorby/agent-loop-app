// Unit tests for themes/hive/scene.js (the growth tree beside the hive): node --test tests/scene.test.js
process.env.TZ = 'Pacific/Auckland';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../growth.js');
const { S, H, Sessions } = require('./hive_kit.js');
const EX = require('../tools/tree_examples.js');

const NOW = '2026-12-10T12:00:00';
const ag = (name, state = 'working', tokens = null, extra = {}) =>
  ({ name, state, running: true, ...(tokens == null ? {} : { week_tokens: { total: tokens } }), ...extra });
const AGENTS = [ag('LOOP', 'working', 9e6, { loop: true }), ag('HIGH-a', 'working', 2.5e7), ag('HIGH-b', 'blocked', 4e6),
  ag('MED-c', 'stalled', 3e5, { running: false }), ag('LOW-d', 'working', 1e6), ag('IMPLEMENT-e', 'working', 1.2e7)];
const young = () => G.derive([], {}, {}, NOW);
const read = (id, day) => ({ id, kind: 'read', done: true, created: `${day}T09:00:00`, done_at: `${day}T15:00:00` });
const grown = (days) => { const { entries, writes } = EX.history(days); return EX.snapshot(entries, writes, days).s; };
const within = (p, b) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;

test('the tree stands on the meadow in a gap to the comb\'s right', () => {
  for (const st of [young(), grown(5 * 365)]) {
    const sc = S.scene(st, AGENTS);
    const g = st.chains[0].segs[0];
    const foot = { x: sc.L.gap.cx + S.SCALE * g.x0, y: sc.L.surface - S.SCALE * g.y0 };
    const half = S.SCALE * g.w0 / 2;
    assert.equal(foot.y, sc.L.surface);
    assert.equal(foot.x, sc.L.gap.cx);
    assert.ok(foot.x - half >= sc.L.comb.x1 + 8, `trunk ${foot.x - half} clear of the comb ${sc.L.comb.x1}`);
    assert.ok(foot.x + half <= sc.L.width - 8, `trunk ${foot.x + half} clear of the right edge ${sc.L.width}`);
    assert.ok(sc.L.gap.x1 - sc.L.gap.x0 >= S.GAP);
    assert.match(sc.svg, new RegExp(`<g class="tree" transform="translate\\(${sc.L.gap.cx} ${sc.L.surface}\\) scale\\(${S.SCALE}\\)"`));
  }
});

test('the bough is the tree\'s branch once the tree is taller than it; over a shorter tree it runs off the scene\'s right', () => {
  // The bough's underside is one run of blocks in a colour of its own.
  const under = (sc) => [...sc.svg.matchAll(/<rect x="(-?\d+)" y="(\d+)" width="(\d+)" height="1" fill="#523621"\/>/g)].map((m) => m.slice(1).map(Number));
  const up = (sc) => (sc.L.surface - sc.L.roof) / S.SCALE;       // how high the bough's top is, in metres
  const small = S.scene(grown(8), AGENTS), tall = S.scene(grown(60), AGENTS);
  assert.ok(grown(8).height < up(small) && grown(60).height > up(tall), `${grown(8).height} m and ${grown(60).height} m either side of ${up(small)} m`);
  const [[x, y, w]] = under(small);
  assert.ok(x >= 0 && x < small.L.comb.x0 && y === small.L.bough - 1);
  assert.ok(x + w >= small.box.x1 + (small.box.x1 - small.box.x0), 'past the widest view');
  const [[x2, , w2]] = under(tall);
  assert.equal(x2 + w2, tall.L.gap.cx, 'it ends in the trunk');
  assert.ok(tall.svg.indexOf('<g class="tree"') < tall.svg.indexOf('#523621'), 'drawn over the trunk');
});

test('the default view frames the bough, every cluster, the meadow and the trunk\'s foot', () => {
  const sc = S.scene(young(), AGENTS);
  for (const cl of sc.L.clusters) {
    assert.ok(within({ x: cl.home.x0, y: cl.home.y0 }, sc.home) && within({ x: cl.home.x0 + cl.home.w, y: cl.home.y0 + cl.home.h }, sc.home), cl.name);
  }
  assert.ok(within({ x: sc.L.comb.x0, y: sc.L.roof - S.HOME_SKY + 1 }, sc.home) && within({ x: sc.L.patch.cx, y: sc.L.surface }, sc.home));
  assert.ok(within({ x: sc.L.gap.cx, y: sc.L.surface }, sc.home), 'the trunk\'s foot');
  const top = Math.min(sc.L.roof - S.HOME_SKY, Math.max(sc.arc.top - 1, sc.L.surface - S.HOME_MAX));   // and the sun's arc
  assert.deepEqual(sc.home, { x0: 0, y0: top, x1: sc.L.width, y1: sc.L.height });
  assert.match(sc.svg, new RegExp(`viewBox="0 ${Math.round(top * 100) / 100} ${sc.L.width} ${Math.round((sc.L.height - top) * 100) / 100}"`));
});

test('a grown tree rises above the default view, and the scene grows to hold it', () => {
  const sc = S.scene(grown(2 * 365), AGENTS);
  assert.ok(sc.tree.y0 < sc.home.y0 - 40, `tree top ${sc.tree.y0}, view top ${sc.home.y0}`);
  assert.equal(sc.box.y0, sc.tree.y0);
  assert.ok(sc.box.x0 <= 0 && sc.box.x1 >= sc.L.width);
  assert.deepEqual([sc.tree.x0, sc.tree.x1, sc.tree.y0], [sc.box.x0, sc.box.x1, sc.box.y0]);
  const drawn = sc.svg.slice(sc.svg.indexOf('<g class="tree"'), sc.svg.indexOf('<g class="hive">'));   // the tree's own drawing (the bough is wood too)
  const wood = [...drawn.matchAll(/<rect x="([-\d.]+)" y="[-\d.]+" width="([\d.]+)" height="[\d.]+" fill="#6e4b2e"\/>/g)];
  const [wx0, wx1] = [Math.min(...wood.map((m) => +m[1])), Math.max(...wood.map((m) => +m[1] + +m[2]))].map((x) => sc.L.gap.cx + S.SCALE * x);
  assert.ok(wx0 >= sc.box.x0 && wx1 <= sc.box.x1, `wood ${wx0}..${wx1} inside ${sc.box.x0}..${sc.box.x1}`);
  assert.equal(sc.box.y1, sc.L.height);
});

test('a tree wider than the hive widens the ground under it', () => {
  const sc = S.scene(grown(5 * 365), [ag('LOOP', 'working', 1, { loop: true })]);
  assert.ok(sc.box.x0 < 0 || sc.box.x1 > sc.L.width, `scene ${sc.box.x0}..${sc.box.x1}, hive 0..${sc.L.width}`);
  const soil = [...sc.svg.matchAll(/<rect x="([-\d.]+)" y="[\d.]+" width="([\d.]+)" height="[\d.]+" fill="#6e5139"\/>/g)];
  assert.equal(soil.length, 1);
  const bw = sc.box.x1 - sc.box.x0;
  assert.equal(+soil[0][1], sc.box.x0 - bw, 'the ground runs a scene width past the left');
  assert.equal(+soil[0][2], 3 * bw, 'and past the right');
});

test('one sky, a grown tree behind the hive and a young one over the grass, the hive\'s tap targets on top of the tree\'s', () => {
  const st = G.derive([{ id: 'r1', kind: 'read', done: true, created: '2026-12-01T09:00:00', done_at: '2026-12-01T15:00:00' }], {}, {}, NOW);
  const sc = S.scene(st, AGENTS);
  assert.equal((sc.svg.match(/fill="#f3f2ea"\/>/g) || []).length, 1, 'one sky rect');
  assert.ok(!sc.svg.includes('fill="#fff"'), 'no white paper behind the tree');
  // A young tree is drawn over the hive's drawing (the meadow's grass would hide it).
  const treeBody = sc.svg.indexOf('<g class="tree"'), hive = sc.svg.indexOf('<g class="hive">'), treeHits = sc.svg.lastIndexOf('<g class="tree"');
  assert.ok(hive < treeBody && treeBody < treeHits);
  // A grown tree stands behind it: the comb hangs in front of its branches.
  const gs = S.scene(grown(365), AGENTS).svg;
  assert.ok(gs.indexOf('<g class="tree"') < gs.indexOf('<g class="hive">') && gs.indexOf('<g class="hive">') < gs.lastIndexOf('<g class="tree"'));
  // So the hive's tap targets lie over the tree's, in a group of their own.
  for (const s of [sc.svg, gs]) {
    const hits = s.lastIndexOf('<g class="hive"><g class="hits"');
    assert.ok(hits > s.lastIndexOf('<g class="tree"') && s.indexOf('data-k="cluster"') > hits && s.indexOf('data-k="seg"') < hits);
    assert.equal(s.split('<g class="hive">').length - 1, 2, 'the drawing, and the tap targets');
  }
  assert.equal((sc.svg.match(/class="bee"/g) || []).length, 6 + 5 + 2 + 5);
});

test('the sky and the night shade reach above the tallest view: a phone held upright, zoomed out as far as it goes', () => {
  for (const [st, usage] of [[young(), null], [young(), { pct: 96, held: true }], [grown(365), { pct: 96, held: true }]]) {
    const sc = S.scene(st, AGENTS, { usage }), b = sc.box;
    const top = b.y1 - 1.1 * 3 * Math.max(b.x1 - b.x0, (b.y1 - b.y0) / 3);       // the app's widest view, three times as tall as wide
    const sky = /<rect x="[-\d.]+" y="([-\d.]+)" width="[\d.]+" height="([\d.]+)" fill="(#[0-9a-f]{6})"\/>/.exec(sc.svg);
    assert.ok(+sky[1] <= top && Math.abs(+sky[1] + +sky[2] - sc.L.surface) < 0.02, `the sky from ${sky[1]} down to the meadow, the view from ${top}`);
    assert.equal(sky[3], usage ? S.NIGHT.sky : '#f3f2ea');
    if (usage) assert.ok(+/class="nightshade" x="[-\d.]+" y="([-\d.]+)"/.exec(sc.svg)[1] <= top, 'the shade as high');
  }
});

test('the height scale stands at the scene\'s left edge, its labels to its right', () => {
  const sc = S.scene(grown(365), AGENTS);
  const m = /<g class="scale">.*?<text x="([-\d.]+)"[^>]*text-anchor="start"[^>]*>(\d+) m<\/text>/.exec(sc.svg);
  assert.ok(m, 'a scale label');
  const x = sc.L.gap.cx + S.SCALE * +m[1];
  assert.ok(x > 0 && x < 1 + 4 * G.CELL * S.SCALE, `label at ${x} blocks, within 4 of the tree's blocks of the edge`);
});

test('without agents the tree still stands, on an empty meadow', () => {
  const sc = S.scene(young(), []);
  assert.equal(sc.L.clusters.length, 0);
  assert.match(sc.svg, /tree: none yet/);                         // nothing grown yet: only the marker
  assert.match(S.scene(G.derive([read('a', '2026-12-01')], {}, {}, NOW), []).svg, /data-k="seg"/);
});

test('a young tree (Q-0036) stands small on the meadow: a marker with its height, a tap target, its own frame', () => {
  const st = G.derive([read('a', '2026-12-01')], {}, {}, NOW);
  assert.ok(st.height >= 0.04 && st.height <= 0.06, `height ${st.height}`);
  const sc = S.scene(st, AGENTS);
  assert.match(sc.svg, />tree: 5 cm ↓<\/text>/);
  assert.match(sc.svg, /data-k="sprout"/);
  const m = sc.svg.match(/<g class="sprout"><text x="([\d.]+)" y="([\d.]+)"/).map(Number);
  assert.ok(within({ x: m[1], y: m[2] }, sc.home) && Math.abs(m[1] - sc.L.gap.cx) < 1e-9, 'the marker is over the trunk, in the default view');
  // Whole tree frames the small tree itself (with its scale), a few blocks across, standing on the surface.
  const w = sc.tree.x1 - sc.tree.x0;
  assert.ok(w > 0.5 && w < 12, `frame ${w} blocks`);
  assert.ok(sc.tree.y1 > sc.L.surface && sc.tree.y0 < sc.L.surface - S.SCALE * st.height, 'the frame holds the tree and its foot');
  assert.ok(sc.tree.x0 < sc.L.gap.cx && sc.L.gap.cx < sc.tree.x1);
  // A grown tree has no marker, and its frame spans the scene.
  const big = S.scene(grown(365), AGENTS);
  assert.doesNotMatch(big.svg, /data-k="sprout"/);
  assert.ok(big.tree.x1 - big.tree.x0 >= big.L.width);
});

test('a cluster is about 1 m on the tree\'s height scale (the owner, C-0007), and the bough one of the tree\'s blocks thick', () => {
  const sc = S.scene(young(), AGENTS);
  const m = (blocks) => blocks / S.SCALE;
  // A cluster grows with its agent's tokens: a typical one is under 1 m, the heaviest user's up to 1.5 m.
  const homes = sc.L.clusters.filter((x) => x.kind === 'home').map((h) => m(h.home.h)).sort((x, y) => x - y);
  assert.ok(homes[Math.floor(homes.length / 2)] <= 1 && homes.every((h) => h >= 0.5 && h <= 1.5), `clusters ${homes} m`);
  assert.equal(m(sc.L.bough - sc.L.roof), G.CELL);
});

test('deadline birds wait up and out from the crown node they land on: further for later deadlines, bigger when near, a dashed line to it', () => {
  const due = (id, deadline) => ({ id, kind: 'task', created: '2026-12-01T09:00:00', deadline, title: id });
  const st = G.derive([...EX.history(365).entries, due('d1', '2026-12-11'), due('d10', '2026-12-20'), due('d90', '2027-03-10'), due('gone', '2026-12-05')], {}, {}, NOW);
  const sc = S.scene(st, AGENTS);
  const top = Math.min(0, sc.tree.y0, sc.arc.top - 1) - S.BIRD_ROOM;
  const sides = [sc.box.x0, sc.box.x1];
  const B = Object.fromEntries(S.birds(st, sc.L, sc.L.gap.cx, top, sides).filter((b) => /^(d\d+|gone)$/.test(b.id)).map((b) => [b.id, b]));
  assert.deepEqual(Object.keys(B).sort(), ['d1', 'd10', 'd90'], 'a passed deadline does not fly');
  const dist = (b) => Math.hypot(b.x - b.land.x, b.y - b.land.y);
  assert.ok(dist(B.d1) < dist(B.d10) && dist(B.d10) < dist(B.d90), 'nearer deadlines are nearer their node');
  assert.ok(Math.abs(dist(B.d1) - (S.BIRD_NEAR + S.BIRD_PER_DAY * 1.5)) < 1, 'a near one is about its distance away');
  assert.ok(B.d1.size > B.d10.size && B.d10.size > B.d90.size && B.d90.size === S.BIRD_SMALL);
  for (const b of Object.values(B)) {
    assert.ok(b.y < b.land.y && Math.sign(b.x - sc.L.gap.cx) === Math.sign(b.land.x - sc.L.gap.cx), `${b.id} above its node, on its side of the trunk`);
    assert.ok(within(b, sc.box) && b.y >= top - 1e-9 && b.x >= sides[0] + S.BIRD_EDGE - 1e-9 && b.x <= sides[1] - S.BIRD_EDGE + 1e-9, `${b.id} inside the sky`);
    const lb = G.layout(st).birds.find((x) => x.id === b.id), k = G.treeScale(st);
    assert.deepEqual(b.land, { x: sc.L.gap.cx + S.SCALE * k * lb.x, y: sc.L.surface - S.SCALE * k * lb.y });
    assert.match(sc.svg, new RegExp(`<g class="bird" data-i="${b.id}"><line [^>]*x2="${Math.round(b.land.x * 100) / 100}" y2="${Math.round(b.land.y * 100) / 100}"[^>]*stroke-dasharray`));
    assert.match(sc.svg, new RegExp(`<g class="hits">.*data-k="bird" data-i="${b.id}"`));
  }
  assert.match(sc.svg, /data-k="bird" data-i="gone"/, 'the passed one perches on the tree');
  // At night the birds are shaded with the rest of the scene, and their tap targets stay above the shade.
  const dark = S.scene(st, AGENTS, { usage: { pct: 95, held: true, woken: [] } }), at = (x) => dark.svg.indexOf(x);
  assert.ok(at('<g class="birds">') < at('nightshade') && at('nightshade') < dark.svg.lastIndexOf('data-k="bird"'));
});

test('night (usage held): a dark sky with stars and a moon in the default view, the scene shaded, z\'s over the shade', () => {
  const day = S.scene(young(), AGENTS);
  assert.doesNotMatch(day.svg, /nightshade|class="zz"|data-still|class="stars"/);
  const sc = S.scene(young(), AGENTS, { usage: { pct: 95, held: true, woken: [] } });
  assert.match(sc.svg, /class="scene night"/);
  assert.match(sc.svg, new RegExp(`fill="${S.NIGHT.sky}"`));
  const stars = [...sc.svg.matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="0\.[35]" height="0\.[35]" fill="#fff6d8"/g)]
    .map((m) => ({ x: +m[1], y: +m[2] }));
  assert.ok(stars.filter((p) => within(p, sc.home)).length >= 20, 'stars in the default view');
  const moon = /<g class="moon"><circle cx="([-\d.]+)" cy="([-\d.]+)"/.exec(sc.svg);
  assert.ok(within({ x: +moon[1], y: +moon[2] }, sc.home) && +moon[2] < sc.L.surface, 'the moon in the default view\'s sky');
  // The shade comes after the tree and the hive, the z's after the shade, the tree's tap targets last; taps pass the shade.
  const at = (s) => sc.svg.indexOf(s);
  assert.ok(at('<g class="hive">') < at('nightshade') && at('nightshade') < at('class="zz"') && at('class="zz"') < sc.svg.lastIndexOf('<g class="tree"'));
  assert.match(sc.svg, /class="nightshade"[^>]*pointer-events="none"/);
  // Every session sleeps: one set of z's per cluster (the queen too), every bee still.
  assert.equal((sc.svg.match(/class="zz"/g) || []).length, sc.L.clusters.length);
  assert.equal((sc.svg.match(/class="bee"/g) || []).length, (sc.svg.match(/class="bee"[^>]*data-still="1"/g) || []).length);
});

test('night: an urgent message wakes only that agent while its session works; it sleeps again when idle', () => {
  const woke = S.scene(young(), AGENTS, { usage: { pct: 95, held: true, woken: ['HIGH-a', 'MED-c'] } });   // MED-c stalled: asleep again
  const cluster = (sc, name) => sc.L.clusters.findIndex((h) => h.name === name);
  const zzOf = (sc, name) => sc.svg.includes(`class="zz" data-c="${cluster(sc, name)}"`);
  assert.ok(!zzOf(woke, 'HIGH-a') && zzOf(woke, 'MED-c') && zzOf(woke, 'LOW-d') && zzOf(woke, 'LOOP'));
  const bees = (sc, name) => [...sc.svg.matchAll(new RegExp(`<g class="bee" data-c="${cluster(sc, name)}"[^>]*>`, 'g'))].map((m) => m[0]);
  assert.ok(bees(woke, 'HIGH-a').length > 0 && bees(woke, 'HIGH-a').every((a) => !a.includes('data-still')), 'the woken cluster\'s bees move');
  assert.ok(bees(woke, 'LOW-d').length > 0 && bees(woke, 'LOW-d').every((a) => a.includes('data-still')), 'a working, unwoken cluster\'s bees sit still');
  const idle = S.scene(young(), AGENTS.map((a) => (a.name === 'HIGH-a' ? { ...a, state: 'idle' } : a)), { usage: { pct: 95, held: true, woken: ['HIGH-a'] } });
  assert.ok(zzOf(idle, 'HIGH-a'), 'woken but idle: asleep again');
});

test('day: the sun rises at the left at 0%, is highest at 47.5%, sets at the right at 95%, its percentage above it', () => {
  const wide = Array.from({ length: 20 }, (_, k) => ag(`MED-${k}`));
  for (const agents of [AGENTS, wide]) {
    const sc = S.scene(young(), agents, { usage: { pct: 0 } }), arc = sc.arc, h = sc.home, at = (p) => S.sunAt(p, arc);
    const [a, m, b] = [at(0), at(47.5), at(95)];
    assert.equal(arc.s, Math.max(1, sc.L.width / S.SUN.per), 'the sun grows with the hive\'s width');
    assert.deepEqual(arc, S.sunArc(sc.L, S.SCALE * (young().height || 0)));
    assert.ok(a.x - arc.reach - h.x0 >= S.SUN.margin - 1e-9 && h.x1 - b.x - arc.reach >= S.SUN.margin - 1e-9, 'near the edges, clear of the height scale');
    assert.ok(Math.abs(m.x - (h.x0 + h.x1) / 2) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && m.y < a.y - 10, 'low at both ends, highest in the middle');
    assert.ok(at(20).x < at(40).x && at(20).y > m.y && at(70).y < b.y, 'x moves right, y rises then falls');
    assert.deepEqual(at(120), b, 'past 95% it stays set');
    for (const [pct, p] of [[0, a], [47.5, m], [95, b]]) {
      assert.ok(p.y - arc.gap - arc.font >= h.y0, `${pct}%: its label inside the default view`);
      assert.ok(p.y + arc.reach <= sc.L.roof - S.SUN.ground + 1e-9, `${pct}%: clear of the bough`);
    }
  }
  const day = S.scene(young(), AGENTS, { usage: { pct: 26.4, held: false } });
  assert.doesNotMatch(day.svg, /class="scene night"|nightshade|class="moon"|class="lamp"/);
  const c = S.sunAt(26.4, day.arc);
  assert.match(day.svg, new RegExp(`<g class="sun"><g [^>]*>.*<circle cx="${Math.round(c.x * 100) / 100}" cy="${Math.round(c.y * 100) / 100}"`));
  assert.match(day.svg, /<text class="sunlabel"[^>]*>26%<\/text>/);
  assert.match(day.svg, /<g class="hits">.*data-k="sky"/);
  // The sun and its label are drawn over the tree and the hive, so neither hides it.
  const i = (x) => day.svg.indexOf(x);
  assert.ok(i('<g class="sun">') > i('<g class="hive">') && i('<g class="sun">') > i('<g class="tree"') && i('sunlabel') > i('<g class="sun">'));
  assert.match(S.scene(young(), AGENTS, { usage: { pct: 40, stale: true } }).svg, /sunlabel[^>]*opacity="0.45">40%\?</);
  assert.doesNotMatch(S.scene(young(), AGENTS).svg, /class="sun"|data-k="sky"/, 'no usage figure: no sun');
});

test('the 5-hour usage is a cloud sliding over the sun, its percentage in it, the sky darker as it fills', () => {
  const skyFill = (svg) => /<rect x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" fill="(#[0-9a-f]{6})"\/>/.exec(svg)[1];
  for (const week of [20, 80]) {                                     // the sun on the left, then on the right
    const at = (pct) => S.scene(young(), AGENTS, { usage: { pct: week }, session: { pct } });
    const sc = at(0), sun = S.sunAt(week, sc.arc), mid = sc.L.width / 2;
    const c0 = S.cloudAt(0, sun.x, sun.y, sc.arc, mid), c50 = S.cloudAt(50, sun.x, sun.y, sc.arc, mid), c100 = S.cloudAt(100, sun.x, sun.y, sc.arc, mid);
    assert.ok(Math.abs(Math.abs(c0.x - sun.x) - (c0.w / 2 + sc.arc.reach)) < 1e-9, `${week}%: at 0% the cloud is just beside the sun`);
    assert.ok((c0.x - sun.x) * (mid - sun.x) > 0, `${week}%: it comes in from the scene's middle`);
    assert.ok(Math.abs(c50.x - sun.x) < Math.abs(c0.x - sun.x) && c100.x === sun.x, `${week}%: at 100% it covers the sun`);
    assert.ok(c0.x - c0.w / 2 >= 0 && c0.x + c0.w / 2 <= sc.L.width, `${week}%: the cloud stays over the hive`);
    assert.match(at(16).svg, /<text class="cloudlabel"[^>]*>16%<\/text>/);
    assert.doesNotMatch(at(16).svg, /5h/, 'the percentage alone');
    assert.match(at(16).svg, /a cloud over it at 16% of the 5-hour usage/);
    const i = (x) => at(16).svg.indexOf(x);
    assert.ok(i('<g class="cloud"') > i('<g class="sun">') && i('sunlabel') > i('<g class="cloud"'), 'over the sun, under its label');
    assert.equal(at(16).svg.split('data-k="sky"').length - 1, 1, 'one tap target for the sun and the cloud');
    assert.ok(sc.box.y0 <= sc.arc.top - 1, 'the scene box holds the sun, so a wide view can show it');
  }
  const sky = (pct) => skyFill(S.scene(young(), AGENTS, { usage: { pct: 30 }, session: { pct } }).svg);
  assert.equal(sky(0), '#f3f2ea');
  assert.equal(sky(100), S.OVERCAST, 'used up: the darkest');
  const lum = (c) => [1, 3, 5].reduce((s, k) => s + parseInt(c.slice(k, k + 2), 16), 0);
  assert.ok(lum(sky(0)) > lum(sky(50)) && lum(sky(50)) > lum(sky(90)) && lum(sky(90)) > lum(sky(100)), 'darker as it fills');
  assert.doesNotMatch(S.scene(young(), AGENTS, { usage: { pct: 30 } }).svg, /class="cloud"/, 'no 5-hour figure: no cloud');
  const night = S.scene(young(), AGENTS, { usage: { pct: 95, held: true }, session: { pct: 50 } });
  assert.doesNotMatch(night.svg, /class="cloud"/, 'night: no sun, no cloud');
  assert.equal(skyFill(night.svg), S.NIGHT.sky);
});

test('night when held, and at 95% with the guard overridden; the lamp when overridden or an Urgent message woke a session', () => {
  assert.deepEqual(Sessions.skyOf({ pct: 50 }), { night: false, lamp: false, held: false, woken: [] });
  assert.deepEqual(Sessions.skyOf({ pct: 94.9, override: true }), { night: false, lamp: false, held: false, woken: [] });
  assert.deepEqual(Sessions.skyOf({ pct: 95, held: true }), { night: true, lamp: false, held: true, woken: [] });
  assert.deepEqual(Sessions.skyOf({ pct: 97, held: false, override: true }), { night: true, lamp: true, held: false, woken: [] });
  assert.deepEqual(Sessions.skyOf({ pct: 95, held: true, woken: ['HIGH-a'] }), { night: true, lamp: true, held: true, woken: ['HIGH-a'] });
  const held = S.scene(young(), AGENTS, { usage: { pct: 95, held: true } });
  assert.match(held.svg, /class="scene night"/);
  assert.doesNotMatch(held.svg, /class="sun"|class="lamp"|lampmask/);
  assert.match(held.svg, /<g class="hits">.*data-k="sky"/, 'the moon is a tap target');
  // Overridden at 97%: night, stars and the moon, a lamp over the queen lifting the shade around it; nobody asleep.
  const lit = S.scene(young(), AGENTS, { usage: { pct: 97, override: true } });
  assert.match(lit.svg, /class="scene night"/);
  assert.match(lit.svg, /class="stars"/);
  assert.match(lit.svg, /class="moon"/);
  const bulb = /<g class="lamp">.*?<circle cx="([-\d.]+)" cy="([-\d.]+)"/.exec(lit.svg).slice(1).map(Number), queen = lit.L.clusters[0].home;
  assert.ok(bulb[0] === queen.cx && bulb[1] < lit.L.roof && Math.hypot(queen.cx - bulb[0], queen.cy - bulb[1]) < 34, 'the bulb over the bough, the queen in its light');
  assert.match(lit.svg, /class="nightshade"[^>]*mask="url\(#lampmask\)"/);
  assert.match(lit.svg, /<mask id="lampmask"[^>]*>.*fill="url\(#lamphole\)"/);
  assert.ok(lit.svg.indexOf('nightshade') < lit.svg.indexOf('<g class="lamp">'), 'the bulb over the shade');
  assert.doesNotMatch(lit.svg, /class="zz"|data-still/);
  assert.match(lit.svg, /at night \(over the weekly limit, a lamp lit\)/);
  // Held, an Urgent message woke HIGH-a: the lamp too, and the other sessions asleep.
  const woke = S.scene(young(), AGENTS, { usage: { pct: 96, held: true, woken: ['HIGH-a'] } });
  assert.match(woke.svg, /<g class="lamp">/);
  assert.match(woke.svg, /class="zz"/);
});

test('the flowers on the scene\'s meadow are the tasks queued for the agents (opts.food)', () => {
  const flowers = (food) => (S.scene(young(), AGENTS, { food }).svg.match(/<g class="flower"/g) || []).length;
  assert.deepEqual([null, { total: 0 }, { total: 3 }, { total: 8 }, { total: 15 }, { total: 30 }].map(flowers), [0, 0, 3, 8, H.FLOWERS_FULL, H.FLOWERS_FULL]);
});

test('a bird flies down onto its crown node as its deadline nears, never near the ground (the owner, 2026-11-27)', () => {
  const due = (id, deadline) => ({ id, kind: 'task', created: '2026-12-01T09:00:00', deadline, title: id });
  for (const history of [EX.history(30).entries, EX.history(2 * 365).entries]) {        // a small tree and a grown one
    const st = G.derive([...history, due('soon', '2026-12-20')], {}, {}, NOW);
    const sc = S.scene(st, AGENTS);
    const top = Math.min(0, sc.tree.y0, sc.arc.top - 1) - S.BIRD_ROOM;
    const k = G.treeScale(st), lowest = Math.max(...G.layout(st).birds.map((b) => sc.L.surface - S.SCALE * k * b.y));
    const sides = [sc.box.x0, sc.box.x1];
    const at = (days) => S.birds({ ...st, birds: st.birds.map((b) => ({ ...b, days })) }, sc.L, sc.L.gap.cx, top, sides).find((b) => b.id === 'soon');
    const path = [45, 14, 3, 0].map(at);
    const dist = path.map((b) => Math.hypot(b.x - b.land.x, b.y - b.land.y));
    for (let i = 1; i < dist.length; i++) assert.ok(dist[i] < dist[i - 1], `closer each step ${dist}`);
    assert.ok(path.every((b) => b.y < b.land.y && b.y <= lowest && b.y < sc.L.surface - 6), 'above its node and the crown, never near the ground');
    assert.ok(path.every((b) => b.y >= top - 1e-9 && b.x >= sides[0] + S.BIRD_EDGE - 1e-9 && b.x <= sides[1] - S.BIRD_EDGE + 1e-9), 'inside the sky');
    assert.ok(path[0].size === S.BIRD_SMALL && path[0].y < path[3].y, 'a far one is small and high');
    assert.ok(new Set(path.map((b) => `${b.land.x},${b.land.y}`)).size === 1, 'one node all the way');
  }
});

test('the sun peaks 5 m above the top of the tree, small or grown, its label clear of the crown', () => {
  for (const st of [young(), grown(30), grown(2 * 365)]) {
    const sc = S.scene(st, AGENTS, { usage: { pct: 47.5 } }), top = sc.L.surface - S.SCALE * st.height;
    const m = S.sunAt(47.5, sc.arc);
    assert.ok(Math.abs(m.y - Math.min(sc.arc.low - S.SUN.lift, top - 5 * S.SCALE)) < 1e-9, `${st.height} m: the peak 5 m over the tree`);
    if (st.height > 1) assert.ok(Math.abs(m.y - (top - 5 * S.SCALE)) < 1e-9);
    assert.ok(m.y + sc.arc.reach < top, 'clear of the crown');
    if (sc.arc.top - 1 >= sc.L.surface - S.HOME_MAX) assert.ok(m.y - sc.arc.gap - sc.arc.font >= sc.home.y0, 'its label inside the default view');
    assert.ok(S.sunAt(0, sc.arc).y === sc.arc.low && S.sunAt(95, sc.arc).y === sc.arc.low, '0% and 95% stay low');
  }
});

test('a "!" on the cluster of a session idle with work, drawn over the night shade too', () => {
  const agents = AGENTS.map((a) => (a.name === 'LOW-d' ? { ...a, state: 'stalled', idle_with_work: ['T-0001'] } : a));
  const sc = S.scene(young(), agents);
  const n = sc.L.clusters.findIndex((h) => h.name === 'LOW-d');
  const bangs = [...sc.svg.matchAll(/<g class="idlebang" data-c="(\d+)"[^>]*><circle cx="([-\d.]+)" cy="([-\d.]+)"/g)];
  assert.equal(bangs.length, 1);
  assert.equal(+bangs[0][1], n);
  const hm = sc.L.clusters[n].home;
  assert.deepEqual([+bangs[0][2], +bangs[0][3]], [hm.x0 + hm.w, hm.y0], 'on its cluster\'s corner');
  assert.doesNotMatch(S.scene(young(), AGENTS).svg, /idlebang/, 'none without idle_with_work');
  const dark = S.scene(young(), agents, { usage: { pct: 95, held: true } });
  assert.ok(dark.svg.indexOf('nightshade') < dark.svg.indexOf('idlebang'), 'drawn over the night shade');
});

test('the seasons of the weekly usage: the meadow, the bough\'s leaves and the tree\'s leaves in its colours', () => {
  const st = grown(5 * 365);
  assert.ok(st.leaves.length > 0);
  const meadow = { spring: '#98c06a', summer: '#87a068', autumn: '#a39a5a', winter: '#f7fafc' };
  const fills = (svg) => new Set([...svg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]));
  for (const [pct, season] of [[10, 'spring'], [30, 'summer'], [60, 'autumn'], [80, 'winter']]) {
    const f = fills(S.scene(st, AGENTS, { usage: { pct } }).svg), [ink, fill] = G.SEASON_LEAF[season];
    assert.ok(f.has(meadow[season]) && f.has(ink) && f.has(fill), `${pct}%: ${season}'s meadow and leaves`);
    for (const other of Object.keys(meadow).filter((o) => o !== season)) assert.ok(!f.has(G.SEASON_LEAF[other][1]), `${pct}%: no ${other} leaves`);
  }
  const f = fills(S.scene(st, AGENTS, { usage: { pct: 60 } }).svg);
  assert.ok(f.has('#d2803a'), 'autumn: fallen leaves on the meadow');
  assert.ok(fills(S.scene(st, AGENTS, { usage: { pct: 10 } }).svg).has('#f4b6c8'), 'spring: blossom on the meadow');
  // No weekly figure: summer, as before seasons.
  const none = fills(S.scene(st, AGENTS).svg);
  assert.ok(none.has(meadow.summer) && none.has(G.SEASON_LEAF.summer[1]) && !none.has(G.SEASON_LEAF.autumn[1]) && !none.has(meadow.winter));
});

test('the cloud greys by pace: white while the 5-hour usage keeps up with the time gone, CLOUD.dark at CLOUD.ahead points ahead', () => {
  const cloud = (ahead) => {
    const svg = S.scene(young(), AGENTS, { usage: { pct: 30 }, session: { pct: 60, ahead } }).svg;
    const m = /<g class="cloud"><g fill="(#[0-9a-f]{6})"[^>]*>.*?<\/g><g fill="(#[0-9a-f]{6})">.*?<\/g><text class="cloudlabel"[^>]* fill="(#[0-9a-f]{6})">60%<\/text>/.exec(svg);
    return m && { edge: m[1], fill: m[2], ink: m[3] };
  };
  const white = { edge: S.CLOUD.edge, fill: S.CLOUD.fill, ink: S.CLOUD.ink };
  for (const ahead of [null, -20, 0]) assert.deepEqual(cloud(ahead), white, `${ahead}: white`);
  const half = cloud(S.CLOUD.ahead / 2), lum = (c) => [1, 3, 5].reduce((s, i) => s + parseInt(c.slice(i, i + 2), 16), 0);
  assert.ok(lum(half.fill) < lum(S.CLOUD.fill) && lum(half.fill) > lum(S.CLOUD.dark) && half.ink === S.CLOUD.ink, `half way: grey ${half.fill}`);
  for (const ahead of [S.CLOUD.ahead, 80]) assert.deepEqual(cloud(ahead), { edge: S.CLOUD.darkEdge, fill: S.CLOUD.dark, ink: S.CLOUD.darkInk }, `${ahead}: dark`);
  assert.deepEqual([null, 0, 25, 50, 100].map(S.cloudShade), [0, 0, 0.5, 1, 1]);
});
