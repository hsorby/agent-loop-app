// The hive: every agent in state/status.json drawn as a comb of honey bees hanging from a bough, over a meadow.
// A pure function of the agents (no clock, no network): the same agents give the same hive on every device.
// Loaded in the browser (window.LoopHive) and by Node (tests).
//
// LOOP is the queen, in her chamber in the middle of the comb. Every other session is a cluster of cells on the comb,
// its name under it. A cluster's shape, contents and lit cells come from its name, so each looks different; its size is
// the session's tokens, the colour of its lit cells is the session's role (HIGH, MED, LOW, IMPLEMENT or other), and
// the number of its bees is its priority. A working session's bees fly out to the meadow and back. A session blocked
// on the owner is capped: its bee sealed in under wax. A session that has stalled or stopped is dark and empty. The flowers
// on the meadow are the tasks queued for the agents, each in the colour of the session it is queued for. Sessions that
// messaged each other (state/messages.json, the last 50) are joined by a trail bees walk, through a gallery below the
// clusters; messages with LOOP go up the comb and along under the bough to the queen. The maintainer is a guard bee
// under the cluster of the session it is working with (status.json usage.maintainer). GOD, the session that profiles
// the agent setup, is a hummingbird with a notepad hovering left of the comb; the issue triage session is a spider on a
// web under the bough to the comb's right, its list of issues caught in the web. In the app's scene (scene.js) the growth tree stands on the meadow
// to the comb's right (layout's opts.gap), and the bough is its branch.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoopHive = api;
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  function hash(...parts) {                       // FNV-1a, 32 bit
    let h = 0x811c9dc5;
    const s = parts.join('␟');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  function rng(...parts) {                        // mulberry32, seeded by the parts
    let a = hash(...parts);
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------------------------------------------------------- what each agent is

  // How many bees a session has by priority: its foragers while it works (the queen's are her court), and the size of
  // the bee sealed in while it is blocked.
  const BEES = { queen: 6, large: 5, medium: 4, small: 2 };
  const SEALED = { queen: 1, large: 2, medium: 1.6, small: 1.3 };
  const SIZE_ORDER = ['queen', 'large', 'medium', 'small'];
  const MOOD_ORDER = ['blocked', 'working', 'quiet'];

  function sizeOf(agent) {
    const role = roleOf(agent);
    return { loop: 'queen', implement: 'large', high: 'large', med: 'medium', low: 'small' }[role];
  }
  // Session priorities (state/priorities.json {name: {priority}}), set by the app when it loads the tree.
  let priorities = {};
  const setPriorities = (p) => { priorities = p || {}; };
  // The session names with a role, from the store's settings.json (LoopSettings.merge; these are its defaults).
  let names = { director: 'LOOP', implement_prefix: 'IMPLEMENT-', default_priority: 'med' };
  function setSettings(s) {
    names = { director: s.sessions.director, implement_prefix: s.sessions.implement_prefix, default_priority: s.default_priority };
    ROLE_TEXT.loop = names.director;
    ROLE_TEXT.implement = names.implement_prefix.replace(/-$/, '');
  }
  // A session's priority: the stored one, else its status row's, else its name's HIGH-/MED-/LOW- prefix, else the
  // default priority.
  function priorityOf(agent) {
    const n = String(agent.name || '');
    const m = /^(HIGH|MED|LOW)-/i.exec(n);
    return (priorities[n] && priorities[n].priority) || agent.priority || (m ? m[1].toLowerCase() : names.default_priority);
  }
  // The role: the director (LOOP), an implementer (the name's IMPLEMENT- prefix), else the priority. It sets the colour
  // of the cluster's lit cells.
  function roleOf(agent) {
    const n = String(agent.name || '');
    if (agent.loop || n === names.director) return 'loop';
    return n.toLowerCase().startsWith(names.implement_prefix.toLowerCase()) ? 'implement' : priorityOf(agent);
  }
  // The role colours, used for the lit cells and wherever the app shows a session. Order: LOOP, IMPLEMENT, high, med, low.
  const LIGHTS = { high: '#e0482f', implement: '#3f8fe0', med: '#f0a92a', low: '#5fb04a', loop: '#f3d36b' };
  const ROLE_ORDER = ['loop', 'implement', 'high', 'med', 'low'];
  const roleRank = (agent) => ROLE_ORDER.indexOf(roleOf(agent));
  // What the app calls each role; setSettings names the director and implementers.
  const ROLE_TEXT = { high: 'high priority', med: 'med priority', low: 'low priority', implement: 'IMPLEMENT', loop: 'LOOP' };
  // blocked: capped, its bee sealed in. working (and running): bees flying. Anything else (stalled, stopped): quiet.
  function moodOf(agent) {
    if (agent.state === 'blocked') return 'blocked';
    if (agent.state === 'working' && agent.running !== false) return 'working';
    return 'quiet';
  }

  const SHAPES = ['oval', 'bean', 'twin', 'tall', 'wide'];
  const CONTENTS = ['eggs', 'brood', 'pollen', 'nectar', 'wax', 'propolis'];
  const C = {
    sky: '#f3f2ea', snore: '#e9ecff', alert: '#e8590c', grass: '#6f8a55', grassLight: '#87a068', topsoil: '#7d5e42', soil: '#6e5139',
    bough: '#6e4b2e', boughDark: '#523621', boughLight: '#86603d', leaf: '#5d7748', leafLight: '#cbd9b4',
    comb: '#ecd49a', combLine: '#cfae6c', wall: '#f7df94', hollow: '#6f4a22', dark: '#3d3a36', walk: '#a87a3a', royalWalk: '#f0ae1c',
    honey: '#f6b21b', glint: '#fff3c0', egg: '#fbf7ea', brood: '#f1e6c8', pollen: '#c7832a', nectar: '#f1dd96', wax: '#e6cf95', propolis: '#8a4f2b',
    cap: '#fbf2d2', capLine: '#a98b4c', royal: '#f3d36b', royalHollow: '#93601f',
    bee: '#231a12', beeGold: '#f4b730', beeFuzz: '#6b4a25', wing: '#f1f7ff', wingLine: '#7f93a8', crown: '#f7c948', crownLine: '#8a5a12',
    spear: '#5b4026', spearTip: '#c9ced4', stem: '#5d7748', petal: '#fbfaf4', eye: '#f2c14e', eyeLight: '#fff6d2', off: '#6d665e',
    label: '#33281b', labelQuiet: '#5c554c', inkUnder: '#fbf0cf',
    paper: '#fbf6e4', paperLine: '#8fb3d9', paperEdge: '#6c6a66',
    hum: '#2f9e6e', humDark: '#1f6f4f', humBelly: '#e9efe2', ruby: '#c8324a', beak: '#24201c',
    web: '#7b838d', spider: '#2a1f16', spiderMark: '#e9d8b8',
  };

  // A cluster's design, fixed by its name.
  function design(name) {
    const r = rng('home', name);
    const contents = [CONTENTS[Math.floor(r() * CONTENTS.length)]];
    if (r() < 0.6) contents.push(CONTENTS[Math.floor(r() * CONTENTS.length)]);
    return {
      shape: SHAPES[Math.floor(r() * SHAPES.length)], contents: [...new Set(contents)], lights: 2 + Math.floor(r() * 3),
      dh: Math.floor(r() * 3) - 1, wiggle: [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1], lean: r() < 0.5 ? -1 : 1, seed: hash('home', name),
    };
  }

  // Is (u, v) (each in [-1, 1] across the cluster's box) inside a cluster of this shape?
  function inside(shape, u, v, lean) {
    const e = (cu, cv, ru, rv) => ((u - cu) / ru) ** 2 + ((v - cv) / rv) ** 2 <= 1;
    if (shape === 'bean') return e(0, 0, 1, 1) && !e(lean * 0.55, -1.05, 0.45, 0.5);
    if (shape === 'twin') return e(-0.42, 0.12, 0.58, 0.88) || e(0.45, -0.08, 0.55, 0.92) || (Math.abs(u) < 0.4 && Math.abs(v - 0.3) < 0.35);
    if (shape === 'tall') return e(0, 0, 0.78, 1);
    if (shape === 'wide') return e(0, 0.12, 1, 0.82);
    return e(0, 0, 1, 1);
  }

  // ---------------------------------------------------------------- layout

  const COL = 11;           // blocks between the sessions' columns across the comb
  const HOME_W = [7, 16];   // a cluster's width in blocks, from the session that used the fewest tokens to the most
  const HOME_H = 12;        // the tallest a cluster can be
  const NO_TOKENS_W = 9;    // the width of a cluster whose session has no token figures
  const SKY = 8;            // sky above the comb in the hive's own drawing (the bough is in it)
  const BOUGH = 4;          // the bough's thickness: one of the tree's own blocks (growth.js CELL)
  const MIDDLE = 20;          // the queen's column in the middle of the comb
  const COURT = [12, 8];    // the queen's chamber
  const PATCH = 45;         // the flower patch's width on the meadow: FLOWERS_FULL flowers, 3 blocks each
  const MARGIN = 6;         // from the outermost columns to the drawing's sides: comb, then the bough's tip
  const HOME_TOP = 5;       // comb between the bough and the upper clusters
  const TIER = 18;          // from the upper clusters to the lower ones (a cluster and its name)
  const GALLERY = 6;        // the band below the clusters the walked trails run through
  const LABEL = 3.4;        // from a cluster's foot to its name's baseline
  const AIR = 16;           // open air between the comb's foot and the meadow, where the bees fly
  const SOIL = 4;           // ground drawn below the meadow's surface
  const BADGER_ROOM = 11;   // blocks of sky (before the bird's scale) added at the left edge for GOD's hummingbird
  // GOD: the session that profiles the agent setup (the owner, 2026-11-27), named badger, GOD or god-...; drawn as a
  // hummingbird (the owner, Q-0002).
  const isGod = (name) => /^(god|badger)\b/i.test(String(name || ''));
  const OWL_ROOM = 9;       // blocks under the bough (before the web's scale) added to the comb's right for the triage owl's web
  // The issue triage session (the owner, 2026-12-01): its name starts issue-triage or has the word owl; drawn as a spider
  // on a web (the owner, Q-0002).
  const isOwl = (name) => /^issue-triage|(^|[-_ ])owl([-_ ]|$)/i.test(String(name || ''));

  // The comb's cells are hexagons standing on a corner, R from centre to corner, in rows hanging from the bough: CW
  // from one cell to the next across, CH from one row down to the next, every other row half a cell over.
  const R = 1.25, CW = Math.sqrt(3) * R, CH = 1.5 * R;
  // The cells (centres {i, j, x, y}) of the comb hanging from y = top whose centres lie in [x0, x1] x [y0, y1] and pass `keep`.
  function cellsIn(top, x0, y0, x1, y1, keep) {
    const out = [];
    for (let j = Math.max(0, Math.ceil((y0 - top - R) / CH)); top + R + j * CH <= y1; j++) {
      const off = (j & 1) / 2;
      for (let i = Math.ceil(x0 / CW - off); (i + off) * CW <= x1; i++) {
        const c = { i, j, x: (i + off) * CW, y: top + R + j * CH };
        if (!keep || keep(c)) out.push(c);
      }
    }
    return out;
  }
  // The cells of the cluster in box hm (of this shape); never none: the cell nearest its centre at least.
  function clusterOf(hm, shape, lean, top) {
    const cells = cellsIn(top, hm.x0, hm.y0, hm.x0 + hm.w, hm.y0 + hm.h,
      (c) => inside(shape, ((c.x - hm.x0) / hm.w) * 2 - 1, ((c.y - hm.y0) / hm.h) * 2 - 1, lean));
    if (cells.length) return cells;
    const all = cellsIn(top, hm.x0 - CW, hm.y0 - CH, hm.x0 + hm.w + CW, hm.y0 + hm.h + CH);
    return [all.reduce((a, b) => (Math.hypot(b.x - hm.cx, b.y - hm.cy) < Math.hypot(a.x - hm.cx, a.y - hm.cy) ? b : a))];
  }
  // Is cell c on the comb {x0, y0, x1, y1}? A slab hanging from the bough, its lower corners rounded.
  function onComb(c, comb) {
    if (c.x < comb.x0 || c.x > comb.x1 || c.y > comb.y1 - R) return false;
    const r = 12, dx = Math.max(0, comb.x0 + r - c.x, c.x - (comb.x1 - r)), dy = Math.max(0, c.y - (comb.y1 - r));
    return dx * dx + dy * dy <= r * r;
  }

  // The flowers on the meadow are the tasks queued for the agents (opts.food = status.json usage.food:
  // {total, per_session}, the ledger's tasks todo or doing): one each, up to FLOWERS_FULL, and none with nothing queued
  // (or no figure). A flower is {x (its stem's block), stem (its height), for (the session it is queued for, or null),
  // role}; one session's flowers stand together, in its role's colour.
  const FLOWERS_FULL = 15;
  function flowersOf(food, patch, roleFor) {
    const n = Math.max(0, Math.min(FLOWERS_FULL, Math.round((food || {}).total || 0)));
    if (!n) return [];
    const owners = Object.entries(food.per_session || {}).sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([name, k]) => Array(Math.max(0, Math.round(k) || 0)).fill(name));
    const mid = (FLOWERS_FULL - 1) / 2;                         // the patch fills from its middle outwards
    const slots = [...Array(FLOWERS_FULL).keys()].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b).slice(0, n).sort((a, b) => a - b);
    return slots.map((s, k) => {
      const who = owners.length > n ? owners[Math.floor((k + 0.5) * owners.length / n)] : owners[k] || null;
      return { x: Math.floor(patch.x0 + (s + 0.5) * patch.w / FLOWERS_FULL), stem: 1 + hash('stem', s) % 3, for: who, role: who ? roleFor(who) : null };
    });
  }

  // A bee's flight from a (on the comb) to b (over the meadow), swooping below the comb's foot (y = low): a polyline.
  function flight(a, b, low, name) {
    const c = { x: a.x + (b.x - a.x) * 0.2 + (hash('swoop', name) % 7) - 3, y: low };
    return Array.from({ length: 9 }, (_, k) => {
      const u = k / 8, v = 1 - u;
      return { x: v * v * a.x + 2 * v * u * c.x + u * u * b.x, y: v * v * a.y + 2 * v * u * c.y + u * u * b.y };
    });
  }

  // agents (status.json agents[]) -> {width, height, roof, bough, foot, surface, gallery, comb, patch, flowers, clusters,
  // paths}, in blocks, y down: the bough's top is at roof and its underside at bough, where the comb ({x0, y0, x1, y1})
  // hangs down to foot; the meadow's surface is below it, with the flower patch ({cx, x0, w}) under the comb's
  // middle. clusters[0] is LOOP (the queen; kind: 'queen') when it is in the status, in her chamber (home) in the middle
  // of the comb; each other cluster (kind: 'home') has its agent, role, size, mood, design, x (its column), tier, home
  // {cx, cy, w, h, x0, y0} (its cluster's box), cells (the cluster's cells), lights (the cells lit in its role's
  // colour), store and honey (its honey cells and their box), climb (the polyline from under the bough down to the
  // cluster), capped (capped: blocked), bees (its bees), trail (the polyline they fly, out to the meadow and back) and
  // speed. Columns go right and left of the queen in turn, by priority, then blocked before working before quiet,
  // then by name; neighbouring clusters hang at alternating depths. opts.messages: state/messages.json ({messages:
  // [{at, from, to}], pairs: [{a, b, count, last}]}); agents named there but missing from the status are drawn as
  // stalled clusters (ghost: true). opts.fit is accepted for the app and does not change the layout. opts.night
  // ({woken: [names]}, while the usage hold is on): every cluster is asleep (cl.asleep) except a woken one whose session
  // is working.
  // A cluster's size is the session's tokens since the weekly reset (agent.week_tokens.total): its width runs from
  // HOME_W[0] to HOME_W[1] with the square root of its share of the largest session's tokens, so its area follows
  // the tokens and a small session stays visible. Without token figures it is NO_TOKENS_W wide. cl.tokens: its tokens.
  // opts.gap: blocks of open meadow to the right of the comb (and of the web), where the app's tree stands (L.gap: {x0, x1, cx}).
  // opts.maintainer (status.json usage.maintainer: {name, at, why, since, source}): the maintainer is no cluster, and
  // its trails are not drawn; L.guard is its guard bee under the cluster of session `at` (under the queen's chamber
  // when `at` is LOOP or not in the hive): {x, y, k (its scale), cluster (an index in clusters, or -1), agent (its status
  // row, or {name}), at, why, since, source}.
  // GOD (isGod) is no cluster either, and its trails are not drawn: the drawing gains BADGER_ROOM * k blocks at its left
  // edge (L.pad) and L.badger is its hummingbird hovering there, beside the top of the comb: {x, y, k, agent (its
  // status row)}.
  // The triage owl (isOwl) likewise: the drawing gains OWL_ROOM * k blocks to the comb's right (L.opad), before the
  // tree's gap, and L.owl is its web there, hanging from the bough's underside at (x, y): {x, y, k, agent}.
  function layout(agents, opts = {}) {
    const mt = opts.maintainer && opts.maintainer.name ? opts.maintainer : null;
    const god = (agents || []).find((a) => a && isGod(a.name)) || null;
    const owl = (agents || []).find((a) => a && isOwl(a.name)) || null;
    const apart = (n) => (mt && n === mt.name) || isGod(n) || isOwl(n);         // drawn on their own, not as clusters
    const all = (agents || []).filter((a) => a && a.name && !apart(a.name));
    const woken = new Set((opts.night && opts.night.woken) || []);
    const known = new Set(all.map((a) => a.name));
    if (opts.messages && (mt || (opts.messages.pairs || []).some((pr) => apart(pr.a) || apart(pr.b)))) {
      opts = { ...opts, messages: { ...opts.messages, pairs: (opts.messages.pairs || []).filter((pr) => !apart(pr.a) && !apart(pr.b)) } };
    }
    for (const pr of (opts.messages || {}).pairs || []) {
      for (const n of [pr.a, pr.b]) {
        if (n && !known.has(n)) { known.add(n); all.push({ name: n, state: 'stalled', running: false, ghost: true }); }
      }
    }
    const list = all.map((agent) => {
      const size = sizeOf(agent), mood = moodOf(agent), role = roleOf(agent);
      return { name: agent.name, agent, size, role, mood, kind: role === 'loop' ? 'queen' : 'home', design: design(agent.name),
        bees: mood === 'working' ? BEES[size] : 0, capped: mood === 'blocked',
        asleep: !!opts.night && !(mood === 'working' && woken.has(agent.name)) };
    }).sort((a, b) => SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size)
      || ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || MOOD_ORDER.indexOf(a.mood) - MOOD_ORDER.indexOf(b.mood) || a.name.localeCompare(b.name));
    const homes = list.filter((h) => h.kind === 'home');
    const right = Math.ceil(homes.length / 2), left = homes.length - right;
    const gap = Math.max(0, Math.round(opts.gap || 0));
    const base = Math.max(48, MIDDLE + 2 * Math.max(right, left, 1) * COL + 2 * MARGIN);
    const bk = Math.max(1, (base + gap) / 100);                // the hummingbird's and the web's scale, as the guard's
    const pad = god ? Math.ceil(BADGER_ROOM * bk) : 0;        // the hummingbird's strip at the left edge
    const opad = owl ? Math.ceil(OWL_ROOM * bk) : 0;        // the web's strip, right of the comb
    const width = base + gap + pad + opad;
    const fx = pad + base / 2, bough = SKY, top0 = bough + HOME_TOP;
    const gallery = top0 + TIER + HOME_H + LABEL + 3;
    const foot = gallery + GALLERY + 2, surface = foot + AIR, height = surface + SOIL;
    const tok = (cl) => Number(((cl.agent || {}).week_tokens || {}).total);
    const most = Math.max(0, ...homes.map(tok).filter(Number.isFinite));
    const patch = { cx: fx, x0: fx - PATCH / 2, w: PATCH };
    const by = new Map(list.map((h) => [h.name, h]));
    const flowers = flowersOf(opts.food, patch, (n) => (by.has(n) ? by.get(n).role : roleOf({ name: n })));
    for (const cl of list.filter((h) => h.kind === 'queen')) {
      const [w, h] = COURT, y0 = top0 + (TIER + HOME_H - h) / 2;
      const home = { cx: fx, cy: y0 + h / 2, w, h, x0: fx - w / 2, y0 };
      // Her court walks a ring round her.
      const ring = Array.from({ length: 13 }, (_, k) => ({ x: fx + Math.cos(k * Math.PI / 6) * (w / 2 - 1.4), y: home.cy + Math.sin(k * Math.PI / 6) * (h / 2 - 1.4) }));
      Object.assign(cl, { x: fx, home, cells: clusterOf(home, 'oval', 1, bough), store: [], lights: [], climb: [], honey: null, trail: ring });
    }
    homes.forEach((cl, i) => {
      const side = i % 2 ? -1 : 1, k = Math.floor(i / 2);
      const x = Math.round(fx + side * (MIDDLE / 2 + COL / 2 + k * COL));
      const tier = k % 2;
      const d = cl.design;
      const t = tok(cl);
      cl.tokens = Number.isFinite(t) ? t : null;
      let w = most > 0 && cl.tokens != null ? Math.round(HOME_W[0] + (HOME_W[1] - HOME_W[0]) * Math.sqrt(Math.max(0, cl.tokens) / most))
        : NO_TOKENS_W;
      w = Math.max(HOME_W[0], Math.min(HOME_W[1], w));            // width follows the tokens alone; the shape varies
      const h = Math.max(5, Math.min(HOME_H, Math.round(w * 0.6) + d.dh + (d.shape === 'tall' ? 1 : 0)));
      const y0 = top0 + tier * TIER + (HOME_H - h);                // clusters of one tier share their foot
      const home = { cx: x, cy: y0 + h / 2, w, h, x0: x - w / 2, y0 };
      const climb = [{ x, y: bough + 1.5 }];
      const depth = y0 - 0.5 - bough;
      d.wiggle.forEach((wg, j) => climb.push({ x: x + 0.8 * wg, y: bough + 1.5 + depth * (j + 1) / 4 }));
      climb.push({ x, y: y0 + 1 });
      const cells = clusterOf(home, d.shape, d.lean, bough);
      const low = Math.max(...cells.map((c) => c.j));
      const store = cells.filter((c) => c.j === low).sort((a, b) => d.lean * (b.x - a.x)).slice(0, Math.max(1, Math.min(3, Math.round(w / 5))));
      const rest = cells.filter((c) => !store.includes(c)).sort((a, b) => a.y - b.y || a.x - b.x);
      const upper = (rest.length ? rest.slice(0, Math.ceil(rest.length / 2)) : store).slice().sort((a, b) => a.x - b.x);
      const nl = Math.min(d.lights, upper.length);
      const lights = Array.from({ length: nl }, (_, j) => upper[Math.floor((j + 0.5) * upper.length / nl)]);
      const sx = store.map((c) => c.x);
      // Its bees fly to the flowers queued for it, else to a spot of their own in the patch.
      const mine = flowers.filter((fl) => fl.for === cl.name), fl = mine[Math.floor(mine.length / 2)];
      const to = fl ? { x: fl.x + 0.5, y: surface - fl.stem - 3.5 } : { x: patch.x0 + 2 + hash('forage', cl.name) % (PATCH - 4), y: surface - 3 };
      Object.assign(cl, { x, tier, home, climb, cells, store, lights,
        honey: { x0: Math.min(...sx) - CW / 2, y0: store[0].y - R, w: Math.max(...sx) - Math.min(...sx) + CW, h: 2 * R },
        trail: flight({ x, y: home.cy }, to, foot + 3, cl.name), speed: FLY });
    });
    const L = { width, height, roof: bough - BOUGH, bough, foot, surface, gallery, patch, flowers, clusters: list, pad, opad,
      comb: { x0: pad + 2, y0: bough, x1: pad + base - 2, y1: foot },
      gap: gap ? { x0: pad + base + opad, x1: pad + base + opad + gap, cx: pad + base + opad + gap / 2 } : null };
    L.paths = pathsOf(L, opts.messages);
    if (mt) {
      const n = list.findIndex((h) => h.kind === 'home' && h.name === mt.at);
      const cluster = n >= 0 ? n : list.findIndex((h) => h.kind === 'queen');
      const k = Math.max(1, width / 100);                  // it grows with the hive, so it reads on a phone (as the "!" does)
      const hm = cluster >= 0 ? list[cluster].home : { cx: fx, y0: top0 + TIER, h: 0 };
      // Under the cluster's name; in a hive so wide that the guard has outgrown that room, at the comb's foot.
      L.guard = { x: hm.cx, y: Math.min(hm.y0 + hm.h + LABEL + 0.6 + 2.4 * k, foot - 0.5 - 0.9 * k), k, cluster,
        agent: (agents || []).find((a) => a && a.name === mt.name) || { name: mt.name },
        at: mt.at || null, why: mt.why || null, since: mt.since || null, source: mt.source || null };
    }
    if (god) L.badger = { x: pad * 0.5, y: bough + 2 + 3 * bk, k: bk, agent: god };
    if (owl) L.owl = { x: pad + base + opad / 2 - 0.5, y: bough, k: bk, agent: owl };
    return L;
  }

  // ---------------------------------------------------------------- message paths

  // A walked trail's width in blocks for n messages: 1 for one, growing as sqrt, at most 3.
  const pathWidth = (n) => Math.min(3, 1 + 0.5 * Math.sqrt(Math.max(0, n - 1)));
  const MAX_PATH_BEES = 8;

  // One path per pair that messaged, from a to b. Between two clusters: down from one cluster's foot to the gallery
  // below every cluster, along it, and up into the other's foot; so a trail never crosses a third cluster. Each pair
  // keeps its own row in the gallery. With LOOP: up the session's own climb, along under the bough and down into the
  // queen's chamber.
  function pathsOf(L, messages) {
    const by = new Map(L.clusters.map((h) => [h.name, h]));
    const msgs = (messages || {}).messages || [];
    const floor = (h) => h.home.y0 + h.home.h - 1.5;
    return ((messages || {}).pairs || []).filter((pr) => by.has(pr.a) && by.has(pr.b) && pr.a !== pr.b && pr.count > 0).map((pr) => {
      const A = by.get(pr.a), B = by.get(pr.b);
      let trail;
      if (A.kind === 'queen' || B.kind === 'queen') {
        const S = A.kind === 'queen' ? B : A, F = A.kind === 'queen' ? A : B;
        if (S.kind === 'queen') return null;
        const qx = F.home.cx + (S.x > F.home.cx ? 2.5 : -2.5);
        trail = [{ x: S.x, y: floor(S) }, ...S.climb.slice().reverse(), { x: qx, y: L.bough + 1.5 }, { x: qx, y: F.home.y0 + 1.5 }];
        if (A.kind === 'queen') trail.reverse();
      } else {
        const gy = L.gallery + 1 + (hash('gallery', pr.a, pr.b) % (GALLERY - 2));
        const off = (n) => (hash('trail', n, pr.a, pr.b) % 3 - 1) * 0.9;    // a little apart where trails share a cluster
        const xa = A.x + off(A.name), xb = B.x + off(B.name);
        trail = [{ x: xa, y: floor(A) }, { x: xa, y: gy }, { x: xb, y: gy }, { x: xb, y: floor(B) }];
      }
      const between = msgs.filter((m) => (m.from === pr.a && m.to === pr.b) || (m.from === pr.b && m.to === pr.a));
      return { a: pr.a, b: pr.b, count: pr.count, last: pr.last, w: pathWidth(pr.count), trail, toQueen: A.kind === 'queen' || B.kind === 'queen',
        bees: Math.min(MAX_PATH_BEES, pr.count),
        ab: between.filter((m) => m.from === pr.a).length, ba: between.filter((m) => m.from === pr.b).length,
        msgs: [...between].sort((x, y) => String(y.at).localeCompare(String(x.at))) };   // newest first
    }).filter(Boolean);
  }

  // Where bee k of a working cluster (or a path) is at time t (seconds): each bee goes along the trail out and back, the
  // bees evenly spaced in phase (offset a quarter step, so no two share a spot going out and back), at the trail's
  // speed in blocks a second (cl.speed: FLY for a cluster's foragers; else SPEED, a walk). dir is +1 heading right,
  // -1 left; ang (radians) is the heading.
  const SPEED = 2.5, FLY = 7;
  function beeAt(cl, k, t) {
    const pts = cl.trail;
    const segs = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
    const len = segs.reduce((a, b) => a + b, 0) || 1;
    const phase = (((t * (cl.speed || SPEED)) / (2 * len) + (k + 0.25) / Math.max(1, cl.bees)) % 1 + 1) % 1;
    const out = phase < 0.5;
    let d = (out ? phase * 2 : 2 - phase * 2) * len;
    for (let i = 0; i < segs.length; i++) {
      if (d <= segs[i] || i === segs.length - 1) {
        const f = segs[i] ? Math.min(1, d / segs[i]) : 0;
        const a = pts[i], b = pts[i + 1];
        const dx = (b.x - a.x) * (out ? 1 : -1), dy = (b.y - a.y) * (out ? 1 : -1);
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, dir: Math.sign(dx) || 1, ang: Math.atan2(dy, dx) };
      }
      d -= segs[i];
    }
    return { x: pts[0].x, y: pts[0].y, dir: 1, ang: 0 };
  }

  // ---------------------------------------------------------------- drawing

  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const toHex = (v) => '#' + v.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
  function grey(c, t) {
    const [r, g, b] = hex(c);
    const l = 0.3 * r + 0.59 * g + 0.11 * b;
    return toHex([r, g, b].map((x) => x + (l * 1.04 - x) * t));
  }
  const toneOf = (cl) => (cl.mood === 'quiet' ? (c) => grey(c, 0.85) : (c) => c);
  const f = (n) => (Math.round(n * 100) / 100).toString();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // The outlines of these cells as one path's `d`, each r from its centre to a corner.
  function hexes(cells, r = R) {
    const a = f(r * Math.sqrt(3) / 2), b = f(r / 2), v = f(r);
    return cells.map((c) => `M${f(c.x)} ${f(c.y - r)}l${a} ${b}v${v}l-${a} ${b}l-${a} -${b}v-${v}z`).join('');
  }

  // A worker bee, facing +x with its legs below, about 2.2 blocks long: a striped abdomen, thorax, head and two
  // antennae; BEE.fly with its wings up, BEE.walk with them folded and its legs out.
  const beeBody = `<ellipse cx="-0.62" cy="0" rx="0.62" ry="0.42" fill="${C.beeGold}"/>`
    + `<path d="M-0.9 -0.33 V0.33 M-0.55 -0.4 V0.4 M-0.2 -0.3 V0.3" stroke="${C.bee}" stroke-width="0.17" fill="none"/>`
    + `<circle cx="0.12" cy="0" r="0.34" fill="${C.beeFuzz}"/><circle cx="0.56" cy="0.02" r="0.25" fill="${C.bee}"/>`
    + `<path d="M0.68 -0.16 L0.92 -0.44 M0.74 -0.08 L1.04 -0.22" stroke="${C.bee}" stroke-width="0.07" stroke-linecap="round" fill="none"/>`;
  const wing = (cx, cy, rx, ry, deg) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${deg} ${cx} ${cy})"`
    + ` fill="${C.wing}" fill-opacity="0.85" stroke="${C.wingLine}" stroke-width="0.06"/>`;
  const beeLegs = `<path d="M-0.1 0.2 L-0.38 0.62 M0.14 0.26 L0.12 0.66 M0.36 0.2 L0.62 0.6" stroke="${C.bee}" stroke-width="0.1" stroke-linecap="round" fill="none"/>`;
  const BEE = { fly: wing(-0.25, -0.62, 0.66, 0.27, 24) + wing(0.05, -0.7, 0.6, 0.25, -58) + beeBody,
    walk: beeLegs + beeBody + wing(-0.5, -0.3, 0.66, 0.2, 7) };
  // The queen, facing +x, about 4.6 blocks long: a long abdomen, short folded wings and a crown.
  const QUEEN = `<path d="M-0.3 0.25 L-0.7 0.8 M0.2 0.3 L0.15 0.85 M0.6 0.25 L1 0.78" stroke="${C.bee}" stroke-width="0.13" stroke-linecap="round" fill="none"/>`
    + `<ellipse cx="-1.5" cy="0" rx="1.5" ry="0.52" fill="${C.beeGold}"/>`
    + `<path d="M-2.5 -0.36 V0.36 M-2 -0.47 V0.47 M-1.5 -0.5 V0.5 M-1 -0.47 V0.47 M-0.5 -0.38 V0.38" stroke="${C.bee}" stroke-width="0.2" fill="none"/>`
    + `<circle cx="0.3" cy="0" r="0.5" fill="${C.beeFuzz}"/><circle cx="0.98" cy="0.02" r="0.38" fill="${C.bee}"/>`
    + `<path d="M1.15 -0.25 L1.5 -0.62 M1.25 -0.1 L1.68 -0.3" stroke="${C.bee}" stroke-width="0.09" stroke-linecap="round" fill="none"/>`
    + wing(-0.7, -0.42, 0.95, 0.24, 6)
    + `<path d="M0.62 -0.3 L0.58 -0.92 L0.8 -0.62 L0.98 -1 L1.16 -0.62 L1.38 -0.92 L1.34 -0.3 Z" fill="${C.crown}" stroke="${C.crownLine}" stroke-width="0.07" stroke-linejoin="round"/>`;
  // The maintainer's guard bee, facing right with a spear held upright (about 3 x 3.2 blocks before its scale; y from -2.3 to 0.9).
  const GUARD = `<g transform="scale(1.35)">${BEE.walk}</g>`
    + `<path d="M1.05 0.8 L1.05 -1.6" stroke="${C.spear}" stroke-width="0.16" stroke-linecap="round"/>`
    + `<path d="M0.78 -1.5 L1.05 -2.3 L1.32 -1.5 Z" fill="${C.spearTip}"/>`
    + `<path d="M0.5 0.25 L1.05 -0.1" stroke="${C.bee}" stroke-width="0.14" stroke-linecap="round"/>`;
  // GOD's hummingbird, hovering at (0, 0) and facing right, towards the comb: its wings a blur above it, its notepad
  // hanging from its feet (about 6.4 x 5.2 blocks before its scale; x from -3 to 3.4, y from -2.3 to 2.9).
  const HUMMINGBIRD = wing(-0.35, -1.3, 1.5, 0.5, -38) + wing(-0.95, -1.05, 1.4, 0.45, -72)
    + `<path d="M-1.4 0.3 L-3 0.95 L-2.6 0.25 L-3 -0.15 L-1.5 -0.25 Z" fill="${C.humDark}"/>`
    + `<ellipse cx="-0.3" cy="0.1" rx="1.4" ry="0.64" transform="rotate(-18 -0.3 0.1)" fill="${C.hum}"/>`
    + `<ellipse cx="-0.05" cy="0.38" rx="0.95" ry="0.3" transform="rotate(-18 -0.05 0.38)" fill="${C.humBelly}"/>`
    + `<circle cx="1.05" cy="-0.55" r="0.56" fill="${C.hum}"/><ellipse cx="1.02" cy="-0.16" rx="0.44" ry="0.25" fill="${C.ruby}"/>`
    + `<circle cx="1.24" cy="-0.66" r="0.11" fill="${C.beak}"/>`
    + `<path d="M1.5 -0.6 L3.4 -0.42" stroke="${C.beak}" stroke-width="0.12" stroke-linecap="round"/>`
    + `<path d="M-0.35 0.7 V1.35 M0.45 0.55 V1.35" stroke="${C.beak}" stroke-width="0.07"/>`
    + `<rect x="-0.85" y="1.35" width="1.8" height="1.5" rx="0.1" fill="${C.paper}" stroke="${C.paperEdge}" stroke-width="0.08"/>`
    + `<rect x="-0.85" y="1.35" width="1.8" height="0.3" fill="${C.paperEdge}"/>`
    + `<path d="M-0.6 1.95 H0.7 M-0.6 2.25 H0.7 M-0.6 2.55 H0.3" stroke="${C.paperLine}" stroke-width="0.09"/>`;
  // The triage owl's web, hanging from the bough's underside at (0, 0): two threads down to a web of eight spokes and
  // three rings round its hub at (0, 4.6), the spider on the hub and its list of issues caught in the web (about
  // 7.2 x 8.3 blocks before its scale; x from -3.6 to 3.6, y from 0 to 8.3).
  const WEB_HUB = 4.6;
  const spoke = (k, r) => `${f(Math.cos((k + 0.5) * Math.PI / 4) * r)} ${f(WEB_HUB + Math.sin((k + 0.5) * Math.PI / 4) * r)}`;
  const SPIDER = `<g fill="none" stroke="${C.web}" stroke-width="0.1" stroke-linejoin="round">`
    + `<path d="M-2.7 0 L${spoke(5, 3.6)} M2.7 0 L${spoke(6, 3.6)} M0 0 V1.3"/>`
    + `<path d="${[...Array(8).keys()].map((k) => `M0 ${WEB_HUB} L${spoke(k, 3.6)}`).join(' ')}"/>`
    + [1.2, 2.4, 3.6].map((r) => `<path d="M${[...Array(8).keys()].map((k) => spoke(k, r)).join(' L')} Z"/>`).join('') + '</g>'
    + `<g transform="rotate(9 1.9 6.3)"><rect x="1.3" y="5.55" width="1.25" height="1.55" rx="0.08" fill="${C.paper}" stroke="${C.paperEdge}" stroke-width="0.06"/>`
    + `<path d="M1.5 5.9 H2.35 M1.5 6.25 H2.35 M1.5 6.6 H2.15" stroke="${C.paperLine}" stroke-width="0.08"/>`
    + `<circle cx="1.55" cy="5.9" r="0.07" fill="${C.alert}"/></g>`
    + `<path d="M-0.3 4.2 L-1.15 3.45 L-1.75 3.75 M-0.35 4.45 L-1.3 4.3 L-1.9 4.75 M-0.35 4.7 L-1.25 5.1 L-1.6 5.75 M-0.25 4.9 L-0.9 5.7 L-0.95 6.35`
    + ` M0.3 4.2 L1.15 3.45 L1.75 3.75 M0.35 4.45 L1.3 4.3 L1.9 4.75 M0.35 4.7 L1.25 5.1 L1.6 5.75 M0.25 4.9 L0.9 5.7 L0.95 6.35"`
    + ` fill="none" stroke="${C.spider}" stroke-width="0.13" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<ellipse cx="0" cy="5.05" rx="0.62" ry="0.8" fill="${C.spider}"/><circle cx="0" cy="4.2" r="0.42" fill="${C.spider}"/>`
    + `<path d="M0 4.7 V5.45 M-0.28 5 H0.28" stroke="${C.spiderMark}" stroke-width="0.1" stroke-linecap="round"/>`;
  const SCALE = 1.15;
  // A bee's transform: moved to p, turned to its heading, never upside down (mirrored when heading left).
  function beePose(p) {
    const ang = p.ang ?? (p.dir < 0 ? Math.PI : 0), dx = Math.cos(ang), dy = Math.sin(ang);
    const left = dx < -1e-9;                    // mirrored, then turned so its head points along (dx, dy)
    const deg = (left ? Math.atan2(-dy, -dx) : ang) * 180 / Math.PI;
    return `translate(${f(p.x)} ${f(p.y)}) rotate(${f(deg + 0)}) scale(${left ? -SCALE : SCALE} ${SCALE})`;
  }

  // A session's cluster: its cells (dark and empty when quiet), what is in them, its drops of honey, the cells lit in its
  // role's colour and, when blocked, its bee sealed in under wax caps.
  function paintHome(cl) {
    const t = toneOf(cl), quiet = cl.mood === 'quiet', r = rng('paint', cl.name);
    const special = new Set([...cl.store, ...cl.lights]);
    const free = cl.cells.filter((c) => !special.has(c));
    let s = `<path d="${hexes(cl.cells)}" fill="${quiet ? C.dark : C.hollow}" stroke="${t(C.wall)}" stroke-width="0.36" stroke-linejoin="round"/>`;
    if (!quiet) {
      for (const what of cl.design.contents) {
        for (let k = 0, n = 1 + Math.floor(r() * 3); k < n && free.length; k++) {
          const c = free[Math.floor(r() * free.length)];
          if (what === 'eggs') s += `<ellipse cx="${f(c.x)}" cy="${f(c.y + 0.2)}" rx="0.2" ry="0.45" fill="${C.egg}"/>`;
          else if (what === 'brood') s += `<circle cx="${f(c.x)}" cy="${f(c.y)}" r="0.62" fill="none" stroke="${C.brood}" stroke-width="0.42"/>`;
          else s += `<path d="${hexes([c], R * 0.72)}" fill="${C[what]}"/>`;
        }
      }
    }
    s += cl.store.map((c) => `<circle cx="${f(c.x)}" cy="${f(c.y)}" r="0.74" fill="${t(C.honey)}"/>`           // a drop of honey in each
      + `<circle cx="${f(c.x - 0.26)}" cy="${f(c.y - 0.28)}" r="0.2" fill="${t(C.glint)}"/>`).join('');
    s += `<path d="${hexes(cl.lights, R * 0.8)}" fill="${quiet ? C.off : LIGHTS[cl.role]}"/>`;
    if (cl.capped) s += sealed(cl, BEE.walk, cl.cells.filter((c) => !cl.lights.includes(c)));
    return `<g class="cluster ${cl.mood}">${s}</g>`;
  }
  // A blocked session's bee, sealed in at its cluster's middle under the wax caps over these cells.
  function sealed(cl, sprite, cells) {
    const k = SEALED[cl.size];
    return `<path class="caps" d="${hexes(cells, R * 0.94)}" fill="${C.cap}" stroke="${C.capLine}" stroke-width="0.2" stroke-linejoin="round"/>`
      + `<g class="sealed" opacity="0.6" transform="translate(${f(cl.home.cx + 0.4 * k)} ${f(cl.home.cy)}) scale(${k})">${sprite}</g>`;
  }
  // LOOP's chamber in the middle of the comb: royal cells, the queen in them; capped when blocked, dark and empty when quiet.
  function paintQueen(cl) {
    const t = toneOf(cl), quiet = cl.mood === 'quiet';
    let s = `<path d="${hexes(cl.cells)}" fill="${quiet ? C.dark : C.royalHollow}" stroke="${t(C.royal)}" stroke-width="0.5" stroke-linejoin="round"/>`;
    const queen = `<g transform="translate(1.1 0.1) scale(1.5)">${QUEEN}</g>`;
    if (cl.capped) s += sealed(cl, queen, cl.cells);
    else if (!quiet) s += `<g class="queen" transform="translate(${f(cl.home.cx)} ${f(cl.home.cy)})">${queen}</g>`;
    return `<g class="cluster royal ${cl.mood}">${s}</g>`;
  }
  // The flower fl on the meadow: a stem, a leaf and a head of four petals round its eye.
  function paintFlower(fl, surface, t) {
    const y = surface - fl.stem, petal = t(fl.role ? LIGHTS[fl.role] : C.petal);
    const rect = (x, yy, w, h, c) => `<rect x="${x}" y="${yy}" width="${w}" height="${h}" fill="${c}"/>`;
    return `<g class="flower"${fl.for ? ` data-for="${esc(fl.for)}"` : ''}>${rect(fl.x, y, 1, fl.stem, t(C.stem))}`
      + (fl.stem > 1 ? rect(fl.x + (hash('leaf', fl.x) % 2 ? 1 : -1), y + 1, 1, 1, t(C.stem)) : '')
      + rect(fl.x, y - 3, 1, 3, petal) + rect(fl.x - 1, y - 2, 3, 1, petal) + rect(fl.x, y - 2, 1, 1, t(fl.role ? C.eyeLight : C.eye)) + '</g>';
  }

  // Map "x,y" -> colour -> SVG rects, one per horizontal run of one colour.
  function rects(px) {
    const rows = new Map();
    for (const [k, c] of px) {
      const [x, y] = k.split(',').map(Number);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push([x, c]);
    }
    let out = '';
    for (const y of [...rows.keys()].sort((a, b) => a - b)) {
      const row = rows.get(y).sort((a, b) => a[0] - b[0]);
      for (let k = 0; k < row.length;) {
        let e = k;
        while (e + 1 < row.length && row[e + 1][0] === row[e][0] + 1 && row[e + 1][1] === row[k][1]) e++;
        out += `<rect x="${row[k][0]}" y="${y}" width="${e - k + 1}" height="1" fill="${row[k][1]}"/>`;
        k = e + 1;
      }
    }
    return out;
  }

  // The name under a cluster, shortened so it stays clear of its neighbours.
  function label(cl) {
    const max = Math.max(6, Math.floor((2 * COL - 4) / 1.2));
    return cl.name.length > max ? cl.name.slice(0, max - 1) + '…' : cl.name;
  }

  // The hive's drawing without its <svg> wrapper: {body, hits, L, zz, alerts}, in blocks (y down, the meadow at
  // L.surface). opts: {t (seconds, for the bees), mini (no names, no tap targets), messages, food, maintainer}.
  // Bees are <g class="bee" data-c=<cluster index> | data-p=<path index> data-a=<bee>>, for the app to move; lit cells
  // glow as <circle class="glow" data-role=<role>>; a blocked cluster has <path class="caps"> and its bee, <g class="sealed">, faint under them.
  // hits holds the tap targets: data-k="cluster" (a group per cluster, data-i its index in layout().clusters; LOOP's holds the
  // flower patch too), data-k="honey" (the honey in a cluster: data-i its cluster index), data-k="path" (data-i its index
  // in layout().paths), and the guard's, the hummingbird's (data-k="badger") and the web's (data-k="owl").
  // opts.scene (for scene.js): no sky (the scene draws it), the meadow runs over opts.span [x0, x1], and the bough runs
  // on to x = opts.boughTo (the tree's trunk, or off the scene); on its own it ends at the drawing's right edge.
  // opts.night (see layout): an asleep cluster's bees sit still on its cluster (data-still, the app leaves them), the
  // trails' bees stand still, and zz holds the z's rising from each asleep cluster (<g class="zz" data-c=<cluster index>>),
  // for the scene to draw over its night shade. alerts: a "!" (<g class="idlebang" data-c>) on each cluster idle with work.
  function parts(agents, opts = {}) {
    const L = layout(agents, opts);
    const [sx0, sx1] = opts.span || [0, L.width];
    const px = new Map();
    for (let i = Math.floor(sx0); i < sx1; i++) {                  // the meadow's grass
      px.set(`${i},${L.surface}`, C.topsoil);
      const g = hash('grass', i) % 4;
      if (g < 3) px.set(`${i},${L.surface - 1}`, g ? C.grass : C.grassLight);
      if (hash('g', i) % 6 === 0) px.set(`${i},${L.surface - 2}`, C.grassLight);
    }
    let comb = '', trails = '', groups = '', flowers = '';
    if (L.clusters.length) {
      const bx0 = Math.floor(L.comb.x0) - 2, bx1 = Math.ceil(opts.boughTo == null ? L.width : opts.boughTo);
      for (let i = bx0; i < bx1; i++) {                            // the bough, tapering to its tip, with a few leaves
        const thin = Math.max(0, 2 - (i - bx0));
        for (let j = L.roof + Math.ceil(thin / 2); j < L.bough - Math.floor(thin / 2); j++) {
          px.set(`${i},${j}`, j === L.bough - 1 ? C.boughDark : hash('bark', i, j) % 9 ? C.bough : C.boughLight);
        }
        if (i < L.width && hash('twig', i) % 13 === 0) {
          for (const [dx, dy, c] of [[0, -1, C.bough], [0, -3, C.leaf], [-1, -2, C.leaf], [1, -2, C.leaf], [0, -2, C.leafLight]]) px.set(`${i + dx},${L.roof + dy}`, c);
        }
      }
      const taken = new Set(L.clusters.flatMap((cl) => cl.cells.map((c) => `${c.i},${c.j}`)));
      const plain = cellsIn(L.bough, L.comb.x0, L.comb.y0, L.comb.x1, L.comb.y1, (c) => onComb(c, L.comb) && !taken.has(`${c.i},${c.j}`));
      comb = `<path class="comb" d="${hexes(plain)}" fill="${C.comb}" stroke="${C.combLine}" stroke-width="0.16"/>`;
    }
    let bees = '', labels = '', hits = '', glow = '', honeys = '', zz = '', alerts = '';
    const still = (cl) => (opts.night && cl.asleep !== false ? ' data-still="1"' : '');     // a trail's bees sleep too
    L.paths.forEach((pa, n) => {
      const pts = pa.trail.map((q) => `${f(q.x)},${f(q.y)}`).join(' ');
      trails += `<polyline class="trail" points="${pts}" fill="none" stroke="${pa.toQueen ? C.royalWalk : C.walk}" stroke-width="${f(pa.w)}"`
        + ' stroke-linejoin="round" stroke-linecap="round" stroke-opacity="0.6"/>';
      for (let k = 0; k < pa.bees; k++) bees += `<g class="bee" data-p="${n}" data-a="${k}"${still(pa)} transform="${beePose(beeAt(pa, k, opts.t || 0))}">${BEE.walk}</g>`;
      if (!opts.mini) hits += `<polyline data-k="path" data-i="${n}" points="${pts}" fill="none" stroke="#000" stroke-opacity="0" stroke-width="${f(Math.max(2.5, pa.w + 1))}"/>`;
    });
    L.clusters.forEach((cl, n) => {
      const hm = cl.home, queen = cl.kind === 'queen', parked = !!opts.night && cl.asleep;
      groups += queen ? paintQueen(cl) : paintHome(cl);
      for (let k = 0; k < cl.bees; k++) {
        // Asleep, its bees sit on its cells; awake, the queen's court walks round her and a cluster's bees fly.
        const seat = cl.cells[Math.floor((k + 0.5) * cl.cells.length / cl.bees)];
        const p = parked ? { x: seat.x, y: seat.y, ang: k % 2 ? Math.PI : 0 } : beeAt(cl, k, opts.t || 0);
        bees += `<g class="bee" data-c="${n}" data-a="${k}"${still(cl)} transform="${beePose(p)}">${queen || parked ? BEE.walk : BEE.fly}</g>`;
      }
      if (cl.asleep) zz += snores(cl, n);
      if (cl.mood !== 'quiet') {
        cl.lights.forEach((l, j) => {
          glow += `<circle class="glow" data-role="${cl.role}" cx="${f(l.x)}" cy="${f(l.y)}" r="1.7"`
            + ` fill="${LIGHTS[cl.role]}" style="animation-delay:${f(-((hash(cl.name, j) % 30) / 10))}s"/>`;
        });
      }
      if (opts.mini) return;
      let bangHit = '';
      // Idle with work (status.json idle_with_work: a task to do, neither working nor blocked): a "!" on its cluster's corner.
      if ((cl.agent.idle_with_work || []).length) {
        const k = Math.max(1, L.width / 100);              // it grows with the hive, so it reads on a phone (as the sun does)
        const bx = hm.x0 + hm.w, by = hm.y0;
        alerts += `<g class="idlebang" data-c="${n}" pointer-events="none"><circle cx="${f(bx)}" cy="${f(by)}" r="${f(1.7 * k)}" fill="${C.alert}"`
          + ` stroke="#fff" stroke-width="${f(0.35 * k)}"/><text x="${f(bx)}" y="${f(by + 0.85 * k)}" font-size="${f(2.5 * k)}" font-weight="900"`
          + ` font-family="ui-monospace, Menlo, Consolas, monospace" text-anchor="middle" fill="#fff">!</text></g>`;
        bangHit = `<rect x="${f(bx - 2 * k)}" y="${f(by - 2 * k)}" width="${f(4 * k)}" height="${f(4 * k)}"/>`;   // a tap on it opens the cluster
      }
      labels += `<text x="${f(hm.cx)}" y="${f(hm.y0 + hm.h + LABEL - 0.6)}" font-size="${queen ? 2.2 : 2}"${queen ? ' font-weight="700"' : ''}`
        + ` font-family="ui-monospace, Menlo, Consolas, monospace" text-anchor="middle" fill="${cl.mood === 'quiet' ? C.labelQuiet : C.label}"`
        + ` stroke="${C.inkUnder}" stroke-width="0.5" paint-order="stroke">${esc(label(cl))}</text>`;
      hits += `<g data-k="cluster" data-i="${n}">${bangHit}`
        + (queen ? `<rect x="${f(L.patch.x0 - 1)}" y="${f(L.surface - 8)}" width="${f(L.patch.w + 2)}" height="9"/>` : '')
        + `<rect x="${f(hm.x0 - 0.5)}" y="${f(hm.y0 - 0.5)}" width="${f(hm.w + 1)}" height="${f(hm.h + LABEL + 0.5)}"/></g>`;
      if (queen) flowers = L.flowers.map((fl) => paintFlower(fl, L.surface, toneOf(cl))).join('');
      else honeys += `<rect data-k="honey" data-i="${n}" x="${f(cl.honey.x0 - 0.3)}" y="${f(cl.honey.y0 - 0.3)}" width="${f(cl.honey.w + 0.6)}" height="${f(cl.honey.h + 0.6)}"/>`;
    });
    // The maintainer's guard bee (L.guard): <g class="guard" data-at data-x data-y data-s> placed by translate(x y) scale(k), so the app
    // can walk it from where it was; its tap target is data-k="guard".
    let guard = '';
    const bt = L.guard;
    if (bt) {
      const k = bt.k;
      guard = `<g class="guard" data-at="${esc(bt.at || '')}" data-x="${f(bt.x)}" data-y="${f(bt.y)}" data-s="${f(k)}" transform="translate(${f(bt.x)} ${f(bt.y)}) scale(${f(k)})">${GUARD}</g>`;
      if (!opts.mini) hits += `<rect data-k="guard" x="${f(bt.x - 2 * k)}" y="${f(bt.y - 2.4 * k)}" width="${f(3.6 * k)}" height="${f(3.4 * k)}"/>`;
    }
    // GOD's hummingbird (L.badger): <g class="badger"> hovering left of the comb; its tap target is data-k="badger".
    let badger = '';
    const bd = L.badger;
    if (bd) {
      badger = `<g class="badger" transform="translate(${f(bd.x)} ${f(bd.y)}) scale(${f(bd.k)})">${HUMMINGBIRD}</g>`;
      if (!opts.mini) hits += `<rect data-k="badger" x="${f(bd.x - 3.1 * bd.k)}" y="${f(bd.y - 2.4 * bd.k)}" width="${f(6.6 * bd.k)}" height="${f(5.4 * bd.k)}"/>`;
    }
    // The triage owl's web (L.owl): <g class="owl"> under the bough, right of the comb; its tap target is data-k="owl".
    let owlG = '';
    const ow = L.owl;
    if (ow) {
      owlG = `<g class="owl" transform="translate(${f(ow.x)} ${f(ow.y)}) scale(${f(ow.k)})">${SPIDER}</g>`;
      if (!opts.mini) hits += `<rect data-k="owl" x="${f(ow.x - 3.7 * ow.k)}" y="${f(ow.y)}" width="${f(7.4 * ow.k)}" height="${f(8.4 * ow.k)}"/>`;
    }
    const body = (opts.scene ? '' : `<rect width="${L.width}" height="${L.surface}" fill="${C.sky}"/>`)
      + `<rect ${sx0 ? `x="${f(sx0)}" ` : ''}y="${L.surface}" width="${f(sx1 - sx0)}" height="${f(L.height - L.surface)}" fill="${C.soil}"/>`
      + `<g shape-rendering="crispEdges">${rects(px)}${flowers}</g>${comb}${trails}${groups}`
      + `<g class="glows" opacity="0.38">${glow}</g>${labels}<g class="bees">${bees}</g>${guard}${badger}${owlG}`;
    return { body, hits: opts.mini ? '' : `<g class="hits" fill="#000" fill-opacity="0">${hits}${honeys}</g>`, L, zz, alerts };
  }

  // Three z's rising from an asleep cluster's cluster, each fading as it rises (style.css .zz).
  function snores(cl, n) {
    const x = cl.home.cx + 1, y = cl.home.y0 + 1;
    const delay = -((hash('zz', cl.name) % 24) / 10);
    return `<g class="zz" data-c="${n}" pointer-events="none" font-family="ui-monospace, Menlo, Consolas, monospace" font-weight="700" fill="${C.snore}"`
      + ` stroke="#1d2236" stroke-width="0.3" paint-order="stroke">`
      + [0, 1, 2].map((j) => `<text x="${f(x + 1.2 * j)}" y="${f(y - 2 * j)}" font-size="${f(1.4 + 0.5 * j)}"`
        + ` style="animation-delay:${f(delay - 0.8 * j)}s">z</text>`).join('') + '</g>';
  }

  // GOD's entries in index.json (items posted from GOD or from its session `name`): its latest profile (the newest
  // content entry titled "...profile...", else its newest content entry), its open questions, and its other open
  // content entries, newest first.
  function godEntries(items, name) {
    const from = (it) => { const n = (it.from && it.from.name) || it.from; return isGod(n) || (name && n === name); };
    const mine = (items || []).filter(from).sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
    const content = mine.filter((it) => it.kind === 'review' && it.category !== 'pr');
    const profile = content.find((it) => /profile/i.test(it.title || '')) || content[0] || null;
    return { profile,
      questions: mine.filter((it) => it.kind === 'question' && it.status === 'open'),
      open: content.filter((it) => it !== profile && it.status === 'open') };
  }

  function svg(agents, opts = {}) {
    const { body, hits, L, zz, alerts } = parts(agents, opts);
    const counts = MOOD_ORDER.map((m) => `${L.clusters.filter((h) => h.mood === m).length} ${m}`).join(', ');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.width} ${L.height}" class="hive" role="img"`
      + ` aria-label="${L.clusters.length} agents: ${counts}">${body}${hits}${zz}${alerts}</svg>`;
  }

  return { FLOWERS_FULL, pathWidth, beePose, hash, rng, sizeOf, setPriorities, setSettings, priorityOf, roleOf, roleRank, moodOf, design, inside, layout, beeAt, parts, svg, label, isGod, isOwl, godEntries,
    BEES, SHAPES, CONTENTS, LIGHTS, ROLE_ORDER, ROLE_TEXT, SPEED, FLY, SCALE, COL };
}));
