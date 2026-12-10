// The Hive tab's scene: the growth tree (drawn by the app's growth kit, the theme api's `growth`) and the hive (hive.js),
// as one drawing.
// The tree stands on the meadow in a gap to the comb's right; the comb hangs from a bough, which is the tree's own
// branch once the tree has grown up to it, and until then reaches in from beyond the scene's right edge. Coordinates are
// the hive's blocks (y down, the meadow at L.surface, the bough's top at L.roof); the tree is drawn at SCALE blocks per
// tree unit (a metre): a block is BLOCK_M = 12.5 cm, and one of the tree's own blocks (CELL = 0.5 m) is 4 of them.
// A pure function like the two it draws (no clock, no network). Loaded in the browser (LoopThemes.hive.Scene) and by Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./hive.js'));
  else { const ns = root.LoopThemes.hive; ns.Scene = factory(ns.Hive); }
}(typeof self !== 'undefined' ? self : this, (H) => {
  'use strict';

  const BLOCK_M = 0.125;        // one of the hive's blocks, in metres (the tree's units)
  const SCALE = 1 / BLOCK_M;    // the hive's blocks per tree unit
  const SKY = '#f3f2ea';        // the day sky
  const NIGHT = { sky: '#1d2340', shade: '#0d1230', star: '#fff6d8', moon: '#f4efd2' };
  // The sky follows the weekly usage (the snapshot's sky): by day a sun crosses the default view on an arc, rising at
  // its left at 0%, highest at sky.sunset / 2 and setting at its right at sky.sunset, with the percentage above it; night
  // from sky.sunset on, or while the usage guard holds. At night a lamp lights the scene when the guard is overridden or
  // an Urgent message woke a session. The sun and its arc grow with the hive's width (1 at SUN.per blocks or less), so
  // they read at the default view's zoom on a phone; the default view's top rises to hold them (sunArc). SUN.ground:
  // blocks of clear sky between the ray tips at the arc's ends and the bough;
  // SUN.margin: from the view's sides (the height scale). Its peak is SUN.peakM metres above the tree's top (and at
  // least SUN.lift blocks above its ends).
  const SUN = { per: 100, r: 2, ray: 1.3, font: 1.7, ground: 6, margin: 8, lift: 14, peakM: 5,
    core: '#f7c948', edge: '#ee9a2e', ink: '#6b4a10' };
  // The 5-hour usage (the snapshot's sky.session) is a cloud over the sun: beside it at 0%, sliding in from the
  // scene's middle to cover it at 100%, its percentage written in it; by day the sky turns overcast towards OVERCAST
  // as it fills (eased, (pct / 100)^2), darkest when the 5 hours are used up. The cloud greys by pace (the snapshot's
  // sky.session.ahead: the usage's percentage points ahead of the time gone in the 5 hours): white when it keeps up,
  // CLOUD.dark (its edge CLOUD.darkEdge) at CLOUD.ahead points ahead or more, its label then in CLOUD.darkInk.
  const CLOUD = { fill: '#ffffff', edge: '#9aa3ad', ink: '#3f4852', w: 3.2, h: 1.5,
    dark: '#7d8794', darkEdge: '#4e5661', darkInk: '#ffffff', ahead: 50 };
  const OVERCAST = '#8e96a3';
  const LAMP = { glass: '#fff1b8', base: '#8a8577', glow: '#ffd77a', reach: 34, drop: 6 };
  const HOME_MAX = 130;         // how far above the meadow the default view rises at most, to hold the sun's arc
  const HOME_SKY = 24;          // blocks of sky above the bough in the default view
  const GAP = 20;               // the least open meadow the tree stands in; it widens with the trunk (trunk + 16)
  const SMALL = 4;              // a tree shorter than this (blocks) gets a marker at its foot, and Whole tree frames it alone
  const f = (v) => String(Math.round(v * 100) / 100);
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  // Deadline birds: a bird waits up and out from the crown node it will land on (growth.layout), 20-60 degrees above
  // the horizontal on that node's side of the trunk, BIRD_NEAR + BIRD_PER_DAY blocks per day to its deadline away
  // (counted up to BIRD_DAYS), and flies down onto the node as the deadline nears; it grows from BIRD_SMALL to 1 block
  // per sprite cell over its last BIRD_GROW days. A dashed line runs to the node; once passed it perches there. The
  // distance is eased into the room the sky has in that direction (D tanh(dist / D), D up to the sky's top and
  // BIRD_EDGE from the scene's sides), so a far bird stays in view and a nearer one is always closer.
  const BIRD_NEAR = 6, BIRD_PER_DAY = 4, BIRD_DAYS = 45, BIRD_SMALL = 0.35, BIRD_GROW = 14, BIRD_EDGE = 3;
  const BIRD_ROOM = 12;         // the sky over the tree birds may use: its top is this far above the tree and the sun

  // Flying birds -> [{id, x, y, size, land: {x, y}}] in scene blocks. G: the growth kit; fx: the trunk's foot; L: the
  // hive's layout; top: the sky's top (y) the birds keep below; sides: the sky's [x0, x1] they keep between.
  function birds(G, state, L, fx, top, sides = [0, L.width]) {
    const k = G.treeScale(state), lb = G.layout(state).birds;
    return (state.birds || []).map((b, n) => ({ b, n })).filter(({ b }) => !b.evil).map(({ b, n }) => {
      const days = Math.min(Math.max(b.days, 0), BIRD_DAYS), dist = BIRD_NEAR + BIRD_PER_DAY * days;
      const land = { x: fx + SCALE * k * lb[n].x, y: L.surface - SCALE * k * lb[n].y };
      const side = land.x < fx ? -1 : land.x > fx ? 1 : (G.rng(state.seed, 'bird-side', b.id)() < 0.5 ? -1 : 1);
      const a = (20 + 40 * G.rng(state.seed, 'bird-angle', b.id)()) * Math.PI / 180;
      const ux = side * Math.cos(a), uy = -Math.sin(a);
      // The room along (ux, uy) before the sky's top or its side.
      const room = Math.min((land.y - top) / -uy, ux > 0 ? (sides[1] - BIRD_EDGE - land.x) / ux : (land.x - sides[0] - BIRD_EDGE) / -ux);
      const D = Math.max(room, BIRD_NEAR), r = D * Math.tanh(dist / D);
      return { id: b.id, x: land.x + r * ux, y: land.y + r * uy, dist: r,
        size: BIRD_SMALL + (1 - BIRD_SMALL) * (1 - Math.min(Math.max(b.days, 0), BIRD_GROW) / BIRD_GROW), land };
    });
  }
  function birdSvg(G, bd) {
    const rows = G.GULL, s = bd.size, w = rows[0].length * s, h = rows.length * s, x0 = bd.x - w / 2, y0 = bd.y - h / 2;
    let px = '';
    rows.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch !== ' ') px += `<rect x="${f(x0 + c * s)}" y="${f(y0 + r * s)}" width="${f(s)}" height="${f(s)}" fill="${ch === '#' ? G.BIRD_INK : G.GULL_FILL}"/>`;
    }));
    const line = `<line x1="${f(bd.x)}" y1="${f(bd.y)}" x2="${f(bd.land.x)}" y2="${f(bd.land.y)}" stroke="${G.BIRD_INK}" stroke-opacity="0.45"`
      + ` stroke-width="0.25" stroke-dasharray="1 1"/>`;
    const hw = Math.max(w, 3) / 2, hh = Math.max(h, 3) / 2;
    return { draw: `<g class="bird" data-i="${esc(bd.id)}">${line}${px}</g>`,
      hit: `<rect x="${f(bd.x - hw)}" y="${f(bd.y - hh)}" width="${f(2 * hw)}" height="${f(2 * hh)}" data-k="bird" data-i="${esc(bd.id)}" fill="#000" fill-opacity="0"/>` };
  }

  // The sun's arc over the hive L: {s (its size), r, reach (centre to ray tip), gap (centre to the label's baseline),
  // font, sunset, x0, x1 (its centre at 0% and sunset %), low (its centre at both ends), apex (at sunset / 2), top (the
  // label's top at the apex)}. tall: the tree's height in blocks; the apex is SUN.peakM metres above its top. sunset:
  // the weekly usage (%) at which night falls (the snapshot's sky.sunset).
  function sunArc(L, tall = 0, sunset = 95) {
    const s = Math.max(1, L.width / SUN.per), r = SUN.r * s, reach = r + SUN.ray * s, gap = r + 1.6 * s, font = SUN.font * s;
    const low = L.roof - SUN.ground - reach, edge = SUN.margin + reach;
    const apex = Math.min(low - SUN.lift, L.surface - tall - SUN.peakM * SCALE);
    return { s, r, reach, gap, font, sunset, x0: edge, x1: L.width - edge, low, apex, top: apex - gap - font };
  }
  // The sun's centre for pct: x linear from arc.x0 (0%) to arc.x1 (arc.sunset), y on a parabola, arc.low at both ends
  // and arc.apex at arc.sunset / 2; past arc.sunset it stays set.
  function sunAt(pct, arc) {
    const u = Math.max(0, Math.min(1, pct / arc.sunset));
    return { x: arc.x0 + u * (arc.x1 - arc.x0), y: arc.low - (arc.low - arc.apex) * (1 - (2 * u - 1) ** 2) };
  }
  const MONO = 'font-family="ui-monospace, Menlo, Consolas, monospace"';
  // The sun (a disc with eight short rays) and, over the scene, its label; a stale figure is drawn faded with a "?".
  function sunSvg(usage, arc) {
    const { x, y } = sunAt(usage.pct, arc), { s, r, reach, gap, font } = arc, op = usage.stale ? ' opacity="0.45"' : '';
    const rays = [...Array(8)].map((_, k) => {
      const a = k * Math.PI / 4, c = Math.cos(a), sn = Math.sin(a);
      return `<line x1="${f(x + c * (r + 0.5 * s))}" y1="${f(y + sn * (r + 0.5 * s))}" x2="${f(x + c * reach)}" y2="${f(y + sn * reach)}"/>`;
    }).join('');
    const text = `${Math.round(usage.pct)}%${usage.stale ? '?' : ''}`;
    const w = Math.max(2 * reach, 0.62 * font * text.length);
    return {
      disc: `<g class="sun"${op}><g stroke="${SUN.edge}" stroke-width="${f(0.45 * s)}" stroke-linecap="round">${rays}</g>`
        + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${SUN.core}" stroke="${SUN.edge}" stroke-width="${f(0.3 * s)}"/></g>`,
      label: `<text class="sunlabel" x="${f(x)}" y="${f(y - gap)}" font-size="${f(font)}" font-weight="700" text-anchor="middle" ${MONO}`
        + ` fill="${SUN.ink}" stroke="${SKY}" stroke-width="${f(0.45 * s)}" paint-order="stroke"${op}>${text}</text>`,
      box: { x0: x - w / 2, y0: y - gap - font, x1: x + w / 2, y1: y + reach },
    };
  }
  // The cloud for the 5-hour usage pct over the sun at (x, y) on arc; mid: the scene's middle (it comes in from that
  // side). -> {x, y, w, h, cover (0..1: how far over the sun), svg, hit}.
  function cloudAt(pct, x, y, arc, mid) {
    const p = Math.max(0, Math.min(1, (pct || 0) / 100)), { s, reach, font } = arc;
    const w = CLOUD.w * reach, h = CLOUD.h * reach, dir = x > mid ? -1 : 1;
    return { x: x + dir * (1 - p) * (w / 2 + reach), y: y + 0.1 * reach, w, h, cover: p, s, font };
  }
  // The cloud's shade for ahead (sessionAhead's points, or null): 0 (white) to 1 (CLOUD.dark).
  const cloudShade = (ahead) => Math.max(0, Math.min(1, (ahead || 0) / CLOUD.ahead));
  function cloudSvg(session, at, op) {
    const { x, y, w, h, s, font } = cloudAt(session.pct, at.x, at.y, at.arc, at.mid);
    const k = cloudShade(session.ahead);
    const puffs = [[-0.28, 0.05, 0.3], [0, -0.18, 0.38], [0.26, 0.02, 0.32], [-0.08, 0.16, 0.3], [0.12, 0.17, 0.28]]
      .map(([dx, dy, r]) => `<circle cx="${f(x + dx * w)}" cy="${f(y + dy * h)}" r="${f(r * h)}"/>`).join('');
    const text = `${Math.round(session.pct)}%`;
    return {
      svg: `<g class="cloud"${op}><g fill="${mixHex(CLOUD.edge, CLOUD.darkEdge, k)}" transform="translate(0 ${f(0.12 * s)})">${puffs}</g>`
        + `<g fill="${mixHex(CLOUD.fill, CLOUD.dark, k)}">${puffs}</g>`
        + `<text class="cloudlabel" x="${f(x)}" y="${f(y + 0.32 * font)}" font-size="${f(0.8 * font)}" font-weight="700"`
        + ` text-anchor="middle" ${MONO} fill="${k > 0.6 ? CLOUD.darkInk : CLOUD.ink}">${text}</text></g>`,
      box: { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 },
    };
  }
  // The colour k (0..1) of the way from #rrggbb a to b.
  function mixHex(a, b, k) {
    const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const [x, y] = [rgb(a), rgb(b)];
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('');
  }
  // The day sky's colour for the 5-hour usage pct: SKY, turning towards OVERCAST as it fills.
  const daySky = (pct) => mixHex(SKY, OVERCAST, Math.max(0, Math.min(1, (pct || 0) / 100)) ** 2);
  // The lamp hanging in the night sky over the queen, LAMP.drop above the bough: a bulb on a cord, its warm glow, and a
  // hole in the night shade around it (a mask) so that part of the scene is lit.
  function lampSvg(L, skyTop) {
    const x = L.patch.cx, y = L.roof - LAMP.drop;
    return {
      x, y,
      bulb: `<g class="lamp"><line x1="${f(x)}" y1="${f(skyTop)}" x2="${f(x)}" y2="${f(y - 2.1)}" stroke="${LAMP.base}" stroke-width="0.2"/>`
        + `<rect x="${f(x - 0.6)}" y="${f(y - 2.3)}" width="1.2" height="1" fill="${LAMP.base}"/>`
        + `<circle cx="${f(x)}" cy="${f(y)}" r="1.5" fill="${LAMP.glass}"/></g>`,
      glow: `<circle class="lampglow" cx="${f(x)}" cy="${f(y)}" r="${LAMP.reach}" fill="url(#lampglow)" pointer-events="none"/>`,
      defs: `<defs><radialGradient id="lampglow"><stop offset="0" stop-color="${LAMP.glow}" stop-opacity="0.32"/>`
        + `<stop offset="1" stop-color="${LAMP.glow}" stop-opacity="0"/></radialGradient>`
        + `<radialGradient id="lamphole"><stop offset="0.15" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient></defs>`,
      hit: `<rect x="${f(x - 2.5)}" y="${f(y - 3)}" width="5" height="5" data-k="sky" fill="#000" fill-opacity="0"/>`,
    };
  }

  // snap: the app's snapshot (themes/README.md: its tree, sessions and sky); G: the growth kit (the theme api's
  // `growth`); opts: {t (seconds, for the bees), hour (for the tree's animals)}.
  // snap.sky.session (the 5-hour usage): a cloud over the sun and an overcast sky (cloudAt, daySky). snap.sky.weekly:
  // the sun by day; at night a sky with stars and a moon, the tree and the hive in shade, and, while held, z's from every
  // asleep cluster (hive.js) drawn over the shade (an overridden guard holds nothing, so its sessions stay awake).
  // The sun, the moon and the lamp are a tap target data-k="sky" (the app shows the usage).
  // snap.sky.season (the weekly usage's season): the tree's leaves, the bough's leaves and the meadow in its colours.
  // -> {svg, L (the hive's layout), arc (the sun's, sunArc), box (the whole scene), home (the default view: the hive, the meadow and the trunk's foot),
  //     tree (the tree, over the scene's width, and the ground it stands on; a small tree's own frame)}; each box is
  //     {x0, y0, x1, y1} in blocks. A small tree (a young one, drawn smaller) has a marker above its foot in the
  //     default view, with its height and a tap target data-k="sprout" (the app zooms to `tree`).
  function scene(snap, G, opts = {}) {
    const state = snap.tree, sk = snap.sky, usage = sk.weekly, ses = sk.session;
    const trunk = SCALE * (state.scale == null ? 1 : state.scale) * (((((state.chains || [])[0] || {}).segs || [])[0] || {}).w0 || 0);
    const gap = 2 * Math.ceil(Math.max(GAP, trunk + 16) / 2);
    const lopts = { ...opts, gap };
    const L = H.layout(snap, lopts);
    const fx = L.gap.cx;
    const tall = SCALE * (state.height || 0);
    const small = tall < SMALL;
    // A grown tree's height scale stands at the scene's left edge; a small tree's beside it, to be seen with it up close.
    const T = G.parts(state, { scene: true, paper: SKY, branchNames: snap.branchNames, hour: opts.hour, season: sk.season,
      scaleX: small ? null : (1 - fx) / SCALE });
    const tx0 = fx + SCALE * T.x0, tx1 = fx + SCALE * (T.x0 + T.w), ty0 = L.surface + SCALE * T.y0;
    const arc = sunArc(L, tall, sk.sunset);
    const flying = birds(G, state, L, fx, Math.min(0, ty0, arc.top - 1) - BIRD_ROOM, [Math.min(0, tx0), Math.max(L.width, tx1)]).map((bd) => ({ ...bd, ...birdSvg(G, bd) }));
    // With a sun, the scene's box holds its arc too (its label's top), so the view, which never shows above it, shows it.
    const sunUp = !sk.night && !!usage;
    const box = { x0: Math.min(0, tx0, ...flying.map((b) => b.x - 4)),
      y0: Math.min(0, ty0, sunUp ? arc.top - 1 : 0, ...flying.map((b) => b.y - 4)),
      x1: Math.max(L.width, tx1), y1: L.height };
    // A small tree's frame: the tree and its height scale, with as much ground below as the tree is tall.
    const tree = small ? { x0: tx0, y0: ty0, x1: tx1, y1: L.surface + (L.surface - ty0) * 0.25 }
      : { x0: box.x0, y0: ty0, x1: box.x1, y1: L.surface + 4 };
    const cm = (state.height || 0) < 1 ? `${Math.round((state.height || 0) * 100)} cm` : `${(state.height || 0).toFixed(1)} m`;
    const sprout = !small ? '' : `<g class="sprout"><text x="${f(fx)}" y="${f(L.surface - tall - 1.2)}" font-size="1.6" text-anchor="middle"`
      + ` font-family="ui-monospace, Menlo, Consolas, monospace" fill="#5b4a2e" stroke="${SKY}" stroke-width="0.4" paint-order="stroke">`
      + `${state.papers && state.papers.length ? `tree: ${cm} ↓` : 'tree: none yet'}</text></g>`;
    const sproutHit = !small ? '' : `<rect x="${f(fx - 4)}" y="${f(L.surface - 5)}" width="8" height="5" data-k="sprout" fill="#000" fill-opacity="0"/>`;
    // The ground and sky run a scene's width past each side, so a view zoomed out past the scene shows no edge.
    const bw = box.x1 - box.x0, span = [box.x0 - bw, box.x1 + bw];
    // The bough is the tree's branch once the tree is taller than it hangs; a shorter tree stands under a bough that
    // reaches in from beyond the scene's right edge.
    const hive = H.parts(snap, { ...lopts, scene: true, span, leaves: G.SEASON_LEAF[sk.season], boughTo: tall > L.surface - L.roof ? fx : span[1] });
    // The default view: the hive, the meadow, the trunk's foot and at least HOME_SKY of sky over the bough, up to the
    // sun's arc (at most HOME_MAX above the meadow: over a taller tree the sun's peak is above it, like the crown, and
    // seen by zooming out).
    const home = { x0: 0, y0: Math.min(L.roof - HOME_SKY, Math.max(arc.top - 1, L.surface - HOME_MAX)), x1: L.width, y1: L.height };
    const place = `translate(${f(fx)} ${f(L.surface)}) scale(${SCALE})`;
    const counts = ['blocked', 'working', 'quiet'].map((m) => `${L.clusters.filter((h) => h.mood === m).length} ${m}`).join(', ');
    // The sky reaches above any view of the scene: a phone held upright shows up to three times as much height as width.
    const skyTop = box.y1 - 4 * Math.max(bw, box.y1 - box.y0), sky = sk.night ? NIGHT.sky : ses ? daySky(ses.pct) : SKY;
    const sun = sunUp ? sunSvg(usage, arc) : null;
    const cloud = sun && ses ? cloudSvg(ses, { ...sunAt(usage.pct, arc), arc, mid: L.width / 2 }, usage.stale ? ' opacity="0.45"' : '') : null;
    const lamp = sk.lamp ? lampSvg(L, skyTop) : null;
    const shadeBox = `x="${f(span[0])}" y="${f(skyTop)}" width="${f(span[1] - span[0])}" height="${f(L.height - skyTop)}"`;
    const night = !sk.night ? null : {
      sky: nightSky(span, skyTop, L.surface - 6, home, L),
      shade: (lamp ? `${lamp.defs}<mask id="lampmask" maskUnits="userSpaceOnUse" ${shadeBox}><rect ${shadeBox} fill="#fff"/>`
        + `<circle cx="${f(lamp.x)}" cy="${f(lamp.y)}" r="${LAMP.reach}" fill="url(#lamphole)"/></mask>` : '')
        + `<rect class="nightshade" ${shadeBox} fill="${NIGHT.shade}" fill-opacity="0.42" pointer-events="none"${lamp ? ' mask="url(#lampmask)"' : ''}/>`
        + (lamp ? lamp.glow + lamp.bulb : '') + hive.zz,
    };
    const moon = sk.night ? moonAt(L) : null;
    // One tap target over the sun, its label and the cloud.
    const sb = sun && (cloud ? { x0: Math.min(sun.box.x0, cloud.box.x0), y0: Math.min(sun.box.y0, cloud.box.y0),
      x1: Math.max(sun.box.x1, cloud.box.x1), y1: Math.max(sun.box.y1, cloud.box.y1) } : sun.box);
    const skyHit = sun ? `<rect x="${f(sb.x0)}" y="${f(sb.y0)}" width="${f(sb.x1 - sb.x0)}" height="${f(sb.y1 - sb.y0)}" data-k="sky" fill="#000" fill-opacity="0"/>` : moon ? `<rect x="${f(moon.x - 3.5)}" y="${f(moon.y - 3.5)}" width="7" height="7" data-k="sky" fill="#000" fill-opacity="0"/>`
      + (lamp ? lamp.hit : '') : '';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(home.x0)} ${f(home.y0)} ${f(home.x1 - home.x0)} ${f(home.y1 - home.y0)}"`
      + ` class="scene${night ? ' night' : ''}" role="img" aria-label="${state.stage}, ${f(state.height)} m tall, over ${L.clusters.length} agents: ${counts}`
      + `${night ? `, at night (${sk.held ? 'usage held' : 'over the weekly limit'}${lamp ? ', a lamp lit' : ''})` : ''}`
      + `${sun ? `, a sun at ${Math.round(usage.pct)}% weekly usage` : ''}${cloud ? `, a cloud over it at ${Math.round(ses.pct)}% of the 5-hour usage` : ''}">`
      + `<rect x="${f(span[0])}" y="${f(skyTop)}" width="${f(span[1] - span[0])}" height="${f(L.surface - skyTop)}" fill="${sky}"/>`
      + (night ? night.sky : '')
      // A grown tree stands behind the hive (the bough and the meadow's grass drawn over it); a young one is drawn over the grass.
      + (small ? `<g class="hive">${hive.body}</g><g class="tree" transform="${place}" shape-rendering="crispEdges">${T.body}</g>`
        : `<g class="tree" transform="${place}" shape-rendering="crispEdges">${T.body}</g><g class="hive">${hive.body}</g>`)
      + (flying.length ? `<g class="birds">${flying.map((b) => b.draw).join('')}</g>` : '')
      + (night ? night.shade : '') + hive.alerts
      + sprout + (sun ? sun.disc + (cloud ? cloud.svg : '') + sun.label : '')
      // Tap targets last: the tree's, then the hive's over them (the comb hangs in front of the tree).
      + `<g class="tree" transform="${place}">${T.hits}</g>` + (hive.hits ? `<g class="hive">${hive.hits}</g>` : '')
      + (sproutHit || flying.length || skyHit ? `<g class="hits">${sproutHit}${flying.map((b) => b.hit).join('')}${skyHit}</g>` : '') + '</svg>';
    return { svg, L, box, home, tree, arc };
  }

  // Stars over the sky [x0, x1] x [y0, y1] (a fixed pattern, thicker in the default view), and a crescent moon in the default view's top right.
  function nightSky([x0, x1], y0, y1, home, L) {
    const r = H.rng('stars');
    let out = '<g class="stars">';
    const scatter = (n, ax, bx, ay, by) => {
      for (let k = 0; k < n; k++) {
        const s = r() < 0.15 ? 0.5 : 0.3;
        out += `<rect x="${f(ax + r() * (bx - ax))}" y="${f(ay + r() * (by - ay))}" width="${s}" height="${s}" fill="${NIGHT.star}"/>`;
      }
    };
    scatter(30, home.x0, home.x1, home.y0, y1);                                   // the default view's sky
    scatter(Math.min(240, Math.round((x1 - x0) * Math.max(0, y1 - y0) / 70)), x0, x1, y0, y1);
    const { x: mx, y: my } = moonAt(L);
    return out + `</g><g class="moon"><circle cx="${f(mx)}" cy="${f(my)}" r="2.6" fill="${NIGHT.moon}"/>`
      + `<circle cx="${f(mx + 1.2)}" cy="${f(my - 0.7)}" r="2.3" fill="${NIGHT.sky}"/></g>`;
  }

  // The moon: in the default view's top right, HOME_SKY - 5 above the bough.
  const moonAt = (L) => ({ x: L.width - 7, y: L.roof - HOME_SKY + 5 });

  return { scene, birds, BIRD_ROOM, BIRD_EDGE, sunArc, sunAt, cloudAt, cloudShade, daySky, CLOUD, OVERCAST, SUN, NIGHT, SCALE, HOME_SKY, HOME_MAX, GAP, SMALL, BIRD_NEAR, BIRD_PER_DAY, BIRD_DAYS, BIRD_SMALL, BIRD_GROW };
}));
