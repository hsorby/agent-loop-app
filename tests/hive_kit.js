// The hive theme's modules for the unit tests, called with status rows the way the app calls them: each call builds
// the app's snapshot (sessions.js) from agents and the inputs the app reads, then draws it.
//   o: {messages (state/messages.json), food (usage.food), maintainer (usage.maintainer), usage (state/usage.json),
//       session ({pct}: the 5-hour usage), night ({woken}: the usage hold on), branchNames}
const Sessions = require('../sessions.js');
const G = require('../growth.js');
const Hive = require('../themes/hive/hive.js');
const Scene = require('../themes/hive/scene.js');

function snap(agents, o = {}, tree = null) {
  const usage = o.night ? { ...(o.usage || {}), held: true, woken: o.night.woken || [] } : o.usage;
  return Sessions.snapshot({ agents, messages: o.messages, food: o.food, maintainer: o.maintainer, usage, session: o.session,
    tree, branchNames: o.branchNames });
}

const H = { ...Hive,
  layout: (agents, o = {}) => Hive.layout(snap(agents, o), o),
  parts: (agents, o = {}) => Hive.parts(snap(agents, o), o),
  svg: (agents, o = {}) => Hive.svg(snap(agents, o), o) };
const S = { ...Scene,
  scene: (state, agents, o = {}) => Scene.scene(snap(agents, o, state), G, o),
  birds: (...args) => Scene.birds(G, ...args) };

module.exports = { H, S, snap, Sessions };
