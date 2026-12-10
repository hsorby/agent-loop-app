// A theme's drawing and scene modules for the unit tests, called with status rows the way the app calls them: each call
// builds the app's snapshot (sessions.js) from agents and the inputs the app reads, then draws it.
//   o: {messages (state/messages.json), food (usage.food), maintainer (usage.maintainer), usage (state/usage.json),
//       session ({pct}: the 5-hour usage), night ({woken}: the usage hold on), branchNames}
// kit(Drawing, Scene) -> {H (the drawing: layout, parts, svg take agents), S (the scene: scene takes a tree and agents),
// snap, Sessions}.
const Sessions = require('../sessions.js');
const G = require('../growth.js');

function snap(agents, o = {}, tree = null) {
  const usage = o.night ? { ...(o.usage || {}), held: true, woken: o.night.woken || [] } : o.usage;
  return Sessions.snapshot({ agents, messages: o.messages, food: o.food, maintainer: o.maintainer, usage, session: o.session,
    tree, branchNames: o.branchNames });
}

function kit(Drawing, Scene) {
  const H = { ...Drawing,
    layout: (agents, o = {}) => Drawing.layout(snap(agents, o), o),
    parts: (agents, o = {}) => Drawing.parts(snap(agents, o), o),
    svg: (agents, o = {}) => Drawing.svg(snap(agents, o), o) };
  const S = { ...Scene,
    scene: (state, agents, o = {}) => Scene.scene(snap(agents, o, state), G, o),
    birds: (...args) => Scene.birds(G, ...args) };
  return { H, S, snap, Sessions };
}

module.exports = { kit, snap, Sessions };
