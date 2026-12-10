// The loop's personal settings: settings.json at the root of the store, read with the tree. Owner, repos, the app's
// URL, the names of the sessions with a role, and the Hive tab's theme (a folder in themes/). A missing file or key falls back to DEFAULTS, so the app works with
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
  });

  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  // The settings from a parsed settings.json (or null): every key it lacks, or has with the wrong type, from DEFAULTS.
  function merge(raw, base = DEFAULTS) {
    const out = {};
    for (const [k, d] of Object.entries(base)) {
      const v = isObj(raw) ? raw[k] : undefined;
      out[k] = isObj(d) ? merge(v, d) : (typeof v === typeof d && v !== '' ? v : d);
    }
    return out;
  }

  // The collab viewer page, next to the app.
  const collabViewer = (s) => s.app_url.replace(/\/?$/, '/') + 'collab.html';

  // Who decided or wrote something: the store writes the role "owner". Legacy: files written before the store's
  // migration name the owner "Hugh"; remove this fallback once every store has run it.
  const isOwner = (by) => by === 'owner' || by === 'Hugh';
  // The owner's note on an issue row. Legacy: hugh_note is the field's name before the migration; remove with isOwner's.
  const ownerNote = (r) => (r && (r.owner_note || r.hugh_note)) || '';

  return { DEFAULTS, merge, collabViewer, isOwner, ownerNote };
});
