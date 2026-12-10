// The loop's personal settings: settings.json at the root of the store, read with the tree. Owner, repos, the app's
// URL, the names of the sessions with a role, the Hive tab's theme (a folder in themes/) and its seasons (the weekly usage
// % where summer, autumn and winter begin). A missing file or key falls back to DEFAULTS, so the app works with
// a store that has no settings.json. Loaded in the browser (window.LoopSettings) and by Node (tests).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoopSettings = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULTS = Object.freeze({
    owner: { name: 'Hugh', github: 'hsorby' },
    repos: { store: 'hsorby/agent-loop-data-store', app: 'hsorby/agent-loop-app', collab_inbox: 'hsorby/loop-collab-inbox' },
    app_url: 'https://hsorby.github.io/agent-loop-app/',
    sessions: { director: 'LOOP', merger: 'merge-coordinator', maintenance: 'maintenance', implement_prefix: 'IMPLEMENT-' },
    default_priority: 'med',
    theme: 'hive',
    seasons: Object.freeze([25, 50, 75]),
  });
  // Keys whose value must pass a check as well as have the default's type.
  const VALID = {
    seasons: (v) => Array.isArray(v) && v.length === 3 && v.every((x, i) => typeof x === 'number' && x > 0 && x < 100 && (i === 0 || x > v[i - 1])),
  };

  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  // The settings from a parsed settings.json (or null): every key it lacks, or has with the wrong type, from DEFAULTS.
  function merge(raw, base = DEFAULTS) {
    const out = {};
    for (const [k, d] of Object.entries(base)) {
      const v = isObj(raw) ? raw[k] : undefined;
      out[k] = isObj(d) ? merge(v, d) : (typeof v === typeof d && v !== '' && (!VALID[k] || VALID[k](v)) ? v : d);
    }
    return out;
  }

  // The collab viewer page, next to the app.
  const collabViewer = (s) => s.app_url.replace(/\/?$/, '/') + 'collab.html';

  // Who decided or wrote something: the store writes the role "owner".
  const isOwner = (by) => by === 'owner';
  // The owner's note on an issue row.
  const ownerNote = (r) => (r && r.owner_note) || '';

  return { DEFAULTS, merge, collabViewer, isOwner, ownerNote };
});
