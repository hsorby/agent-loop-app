// The hive theme's entry: mounts the scene (scene.js) in the Hive tab and keeps it moving. The view is a camera over
// the scene (in the hive's blocks; kept across updates until Reset): Ctrl+wheel or a trackpad pinch zooms toward the
// pointer, a mouse drag pans, Shift+wheel (or a sideways swipe) pans sideways; on a phone two fingers pinch and pan,
// and one finger scrolls the page. It opens on the hive, the meadow and the trunk's foot; the rest of the tree is above,
// a drag (or "Whole tree") away. Hover (tap on a phone) a part for its info line, which the app writes (api.show).
// Bees move with requestAnimationFrame (about 20 frames a second, only while the tab shows), and stay still for people
// who ask for reduced motion. The contract it implements: themes/README.md.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./hive.js'), require('./scene.js'));
  else { const ns = root.LoopThemes.hive; ns.theme = factory(ns.Hive, ns.Scene); }
}(typeof self !== 'undefined' ? self : this, (H, SC) => {
  'use strict';

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const make = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    n.append(...kids);
    return n;
  };

  // A tap target (an element with data-k) as the app's target (themes/README.md, "Targets").
  function targetOf(t, L) {
    const k = t.dataset.k, i = t.dataset.i;
    if (k === 'cluster') return { kind: 'session', name: L.clusters[+i].name };
    if (k === 'honey') return { kind: 'focus', name: L.clusters[+i].name };
    if (k === 'path') return { kind: 'messages', a: L.paths[+i].a, b: L.paths[+i].b };
    if (k === 'guard') return { kind: 'maintainer' };
    if (k === 'badger') return { kind: 'profiler' };
    if (k === 'owl') return { kind: 'triage' };
    if (k === 'sky') return { kind: 'usage' };
    return { kind: 'tree', part: k, id: i, branch: t.dataset.b };     // the tree's own targets (the growth kit's)
  }

  // One mounted hive: mount(container, snapshot, api) draws it, update(snapshot) redraws it keeping the camera and a
  // tapped session's info, unmount() stops it.
  let cur = null;

  function mount(container, snapshot, api) {
    unmount();
    const st = { container, api, cam: null, pinnedSession: null, frame: 0, draw: null, drag: null, dragged: false, view: null };
    st.onMove = (ev) => {
      const d = st.drag;
      if (!d) return;
      if (Math.abs(ev.clientX - d.x0) + Math.abs(ev.clientY - d.y0) > 4) d.moved = true;
      d.pan(ev.clientX - d.x, ev.clientY - d.y);
      d.x = ev.clientX; d.y = ev.clientY;
    };
    st.onUp = () => { st.dragged = !!(st.drag && st.drag.moved); st.drag = null; };
    st.onResize = () => { if (st.draw) st.draw(); };
    // Escape closes a pinned info line while the hive shows.
    st.onKey = (ev) => { if (ev.key === 'Escape' && st.release && st.view && st.view.isConnected) st.release(); };
    window.addEventListener('pointermove', st.onMove);
    window.addEventListener('pointerup', st.onUp);
    window.addEventListener('resize', st.onResize);
    document.addEventListener('keydown', st.onKey);
    cur = st;
    render(snapshot);
  }

  function update(snapshot) {
    if (cur) render(snapshot);
  }

  function unmount() {
    if (!cur) return;
    cancelAnimationFrame(cur.frame);
    window.removeEventListener('pointermove', cur.onMove);
    window.removeEventListener('pointerup', cur.onUp);
    window.removeEventListener('resize', cur.onResize);
    document.removeEventListener('keydown', cur.onKey);
    cur.container.replaceChildren();
    cur = null;
  }

  function render(snapshot) {
    const st = cur, api = st.api;
    const sc = SC.scene(snapshot, api.growth, { t: performance.now() / 1000 });
    const L = sc.L;
    // Hover or tap: the info line. Every segment of the same paper lights up. A tap pins it, so the mouse can cross
    // the scene to its buttons; a tap on open ground unpins it.
    let shown = null, pinned = false;
    const show = (t, tapped) => {
      if (pinned && !tapped) return;
      if (tapped) st.pinnedSession = t && t.dataset.k === 'cluster' ? (L.clusters[+t.dataset.i] || {}).name || null : null;
      if (!t && tapped) {                           // a tap on open ground clears the info line
        shown = null; pinned = false;
        viewer.view.querySelectorAll('.hits .on').forEach((n) => n.classList.remove('on'));
        api.show(null, true);
        return;
      }
      if (!t || (t === shown && !tapped)) return;
      if (!api.show(targetOf(t, L), !!tapped)) return;
      shown = t; pinned = !!tapped;
      const k = t.dataset.k, i = t.dataset.i;
      viewer.view.querySelectorAll('.hits .on').forEach((n) => n.classList.remove('on'));
      const lit = t.dataset.b === 'trunk' && (k === 'seg' || k === 'branch') ? '.hits [data-b="trunk"]'      // the whole trunk
        : k === 'seg' ? `.hits [data-k="seg"][data-i="${CSS.escape(i)}"]:not([data-b="trunk"])` : null;   // the paper, on the branches
      (lit ? viewer.view.querySelectorAll(lit) : [t]).forEach((n) => n.classList.add('on'));
    };
    const viewer = sceneViewer(st, sc, show);
    st.view = viewer.view;
    st.release = () => show(null, true);
    st.container.replaceChildren(viewer.el);
    viewer.start();
    // A cluster tapped before this redraw (a poll, coming back to the tab) stays open.
    const again = st.pinnedSession ? L.clusters.findIndex((h) => h.name === st.pinnedSession) : -1;
    if (again >= 0) show(viewer.view.querySelector(`.hits [data-k="cluster"][data-i="${again}"]`), true);
    else st.pinnedSession = null;
    animateBees(st, viewer.view, L.clusters, L.paths);
    walkGuard(st, viewer.view);
  }

  function sceneViewer(st, sc, show) {
    const view = make('div', { class: 'gview scene' });
    view.innerHTML = sc.svg;
    const svgEl = view.querySelector('svg');
    svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const size = () => ({ W: view.clientWidth || 1, H: view.clientHeight || 1 });
    const sprout = svgEl.querySelector('.sprout');
    // The closest zoom: 12 blocks across, or a small (young) tree's own frame, so it can be seen up close.
    const narrowest = () => Math.min(12, 0.9 * (sc.tree.x1 - sc.tree.x0));
    const widest = () => { const { W, H } = size(); return 1.1 * Math.max(sc.box.x1 - sc.box.x0, (sc.box.y1 - sc.box.y0) * W / H); };
    // A box shown whole: centred across, its foot at the view's foot.
    const frame = (b) => {
      const { W, H } = size();
      const w = Math.min(widest(), Math.max(b.x1 - b.x0, (b.y1 - b.y0) * W / H));
      return { x: (b.x0 + b.x1) / 2 - w / 2, y: b.y1 - w * H / W, w };
    };
    const draw = () => {
      if (!view.isConnected) return;
      const { W, H } = size(), b = sc.box, c = st.cam;
      c.w = Math.max(narrowest(), Math.min(widest(), c.w));
      const h = c.w * H / W;
      // Across: inside the scene, or centred on it when wider. Up and down: never below the meadow's ground, and the
      // top no higher than the tree's unless the view is taller than the scene.
      c.x = c.w >= b.x1 - b.x0 ? (b.x0 + b.x1 - c.w) / 2 : Math.max(b.x0, Math.min(b.x1 - c.w, c.x));
      c.y = Math.max(Math.min(b.y0, b.y1 - h), Math.min(b.y1 - h, c.y));
      svgEl.setAttribute('viewBox', [c.x, c.y, c.w, h].map((v) => Math.round(v * 100) / 100).join(' '));
      // A young tree's marker ("tree: 7 cm ↓", ~12 blocks wide) points it out in the default view; zoomed in, the tree is seen.
      if (sprout) sprout.style.display = c.w < 20 ? 'none' : '';
    };
    const zoomAt = (k, px, py) => {               // k > 1 zooms in, about the point (px, py) of the view
      const { W, H } = size(), c = st.cam;
      if (px == null) { px = W / 2; py = H / 2; }
      const u = c.w / W, wx = c.x + px * u, wy = c.y + py * u;
      c.w = Math.max(narrowest(), Math.min(widest(), c.w / k));
      c.x = wx - px * c.w / W; c.y = wy - py * c.w / W;
      draw();
    };
    const pan = (dx, dy) => { const u = st.cam.w / size().W; st.cam.x -= dx * u; st.cam.y -= dy * u; draw(); };
    const at = (ev) => { const r = view.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    view.addEventListener('wheel', (ev) => {
      const px = ev.deltaMode === 1 ? 40 : ev.deltaMode === 2 ? 400 : 1;
      if (ev.ctrlKey) { ev.preventDefault(); zoomAt(Math.exp(-ev.deltaY * px * 0.0025), ...at(ev)); }
      else if (ev.shiftKey) { ev.preventDefault(); pan(-(ev.deltaX || ev.deltaY) * px, 0); }
      else if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) { ev.preventDefault(); pan(-ev.deltaX * px, 0); }
    }, { passive: false });
    view.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType !== 'mouse' || ev.button !== 0) return;
      st.drag = { x0: ev.clientX, y0: ev.clientY, x: ev.clientX, y: ev.clientY, moved: false, pan };
    });
    let pinch = null;                              // two fingers: their midpoint and spread on the last move
    const fingers = (ev) => {
      const r = view.getBoundingClientRect(), [a, b] = ev.touches;
      return { x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top,
        d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 };
    };
    const touch = (ev) => {
      if (ev.touches.length !== 2) { pinch = null; return; }
      ev.preventDefault();
      const p = fingers(ev);
      if (pinch) { zoomAt(p.d / pinch.d, p.x, p.y); pan(p.x - pinch.x, p.y - pinch.y); }
      pinch = p;
    };
    for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) view.addEventListener(t, touch, { passive: false });
    // A young tree's papers are a few pixels wide on screen: off any target, or on the sky's (the sun's tap box, with
    // its cloud, can reach the tree's side), the nearest tree target within REACH px (a finger's or a pointer's
    // width) is picked. The hive's targets keep their taps (the comb hangs in front of the tree's branches), and so
    // does the young tree's marker (it zooms to the tree).
    const pick = (ev) => {
      const direct = ev.target.closest('[data-k]');
      if (direct && (direct.dataset.k === 'sprout' || direct.closest('.tree, .hive'))) return direct;
      const reach = ev.pointerType === 'mouse' ? 12 : 22;
      let best = null, bd = reach;
      svgEl.querySelectorAll('.tree .hits [data-k]').forEach((n) => {
        const b = n.getBoundingClientRect();
        const d = Math.hypot(Math.max(b.left - ev.clientX, 0, ev.clientX - b.right), Math.max(b.top - ev.clientY, 0, ev.clientY - b.bottom));
        if (d <= bd) { best = n; bd = d; }
      });
      return best || direct;
    };
    svgEl.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse') show(pick(ev)); });
    svgEl.addEventListener('click', (ev) => {
      if (st.dragged) { st.dragged = false; return; }
      const t = pick(ev);
      if (t && t.dataset.k === 'sprout') { goto(sc.tree); return; }     // a young tree's marker: zoom to the tree
      show(t, true);
    });
    const goto = (b) => { st.cam = frame(b); draw(); };
    const zoom = make('div', { class: 'gzoom' },
      make('button', { class: 'ghost', title: 'zoom in', onclick: () => zoomAt(1.5) }, '+'),
      make('button', { class: 'ghost', title: 'zoom out', onclick: () => zoomAt(1 / 1.5) }, '−'),
      make('button', { class: 'ghost', title: 'the whole tree', onclick: () => goto(sc.tree) }, 'Whole tree'),
      make('button', { class: 'ghost', title: 'back to the hive and the trunk', onclick: () => goto(sc.home) }, 'Reset'));
    // The view fills the screen below its top (at least 260 px); the camera starts on the hive.
    const start = () => {
      const top = view.getBoundingClientRect().top + window.scrollY;
      view.style.height = `${Math.max(260, Math.round(window.innerHeight - top - 10))}px`;
      if (!st.cam) st.cam = frame(sc.home);
      draw();
    };
    st.draw = start;
    return { el: make('div', { class: 'gwrap' }, view, zoom), view, start };
  }

  function animateBees(st, view, clusters, paths) {
    cancelAnimationFrame(st.frame);
    if (reduced()) return;
    const bees = [...view.querySelectorAll('.bee:not([data-still])')].map((g) => ({ g, cl: g.dataset.p != null ? paths[+g.dataset.p] : clusters[+g.dataset.c], k: +g.dataset.a }));
    if (!bees.length) return;
    let last = 0;
    const step = (now) => {
      if (!view.isConnected || cur !== st) return;
      st.frame = requestAnimationFrame(step);
      if (now - last < 50 || document.hidden) return;
      last = now;
      for (const a of bees) a.g.setAttribute('transform', H.beePose(H.beeAt(a.cl, a.k, now / 1000)));
    };
    st.frame = requestAnimationFrame(step);
  }

  // When the guard has moved to another session since this device last drew it (the theme's stored `guard`: {at, x,
  // y}), it walks across the comb from there (4 blocks a second, facing its way).
  function walkGuard(st, view) {
    const g = view.querySelector('.guard');
    if (!g) return;
    const { at, x, y, s } = { at: g.dataset.at, x: +g.dataset.x, y: +g.dataset.y, s: +g.dataset.s };
    let from = null;
    try { from = JSON.parse(st.api.store.get('guard') || 'null'); } catch (e) { /* unreadable: no walk */ }
    st.api.store.set('guard', JSON.stringify({ at, x, y }));
    if (!from || from.at === at || !Number.isFinite(from.x) || !Number.isFinite(from.y) || Math.hypot(from.x - x, from.y - y) < 0.5 || reduced()) return;
    const dir = x < from.x ? -1 : 1;
    const pose = (bx, by) => `translate(${bx}px, ${by}px) scale(${dir * s}, ${s})`;
    g.style.transform = pose(from.x, from.y);
    g.getBoundingClientRect();                       // start from there before the transition
    g.style.transition = `transform ${Math.min(12, Math.max(2, Math.hypot(from.x - x, from.y - y) / 4)).toFixed(1)}s linear`;
    g.style.transform = pose(x, y);
    g.addEventListener('transitionend', () => { g.style.transition = ''; g.style.transform = ''; }, { once: true });
  }

  return { mount, update, unmount, targetOf };
}));
