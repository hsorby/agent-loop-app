// A PR-review bundle's rows: what each row's Approve and Changes buttons do, from the PR's state and the owner's
// latest verdict. Pure functions of the bundle row (item.json bundle.prs[]) and the verdicts sent (answers/*.json
// prs[]). Loaded in the browser (window.LoopBundles) and by Node (tests/bundles.test.js).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoopBundles = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // A PR's key, the same whether its repo is given with its owner ("hsorby/agent-loop-app") or without ("agent-loop-app").
  const key = (p) => `${String(p.repo || '').split('/').pop()}#${p.pr}`;

  // Each PR's latest verdict over the answers sent (oldest first): {key: {verdict, text, at, head}}. head: the PR's
  // head when the verdict was sent (null in answers from before the app recorded it).
  function latestVerdicts(answers) {
    const out = {};
    for (const a of answers || []) {
      for (const r of (a && a.prs) || []) {
        if (r.verdict) out[key(r)] = { verdict: r.verdict, text: r.text || '', at: a.at, head: r.head || null };
      }
    }
    return out;
  }

  // A bundle row's state, from its PR (p: the bundle row; p.state "merged" or "closed" once the merge coordinator
  // records it, left out while open) and its latest verdict g (or null) -> {phase, approve, changes, note}:
  //   merged | closed: both buttons off; the note says so.
  //   approved: Approve was sent for the PR's current head: Approve off (shown as sent), Changes still on.
  //   changes: Changes was sent for the current head: both on (Approve, or more changes).
  //   new: a verdict was sent for an earlier head: both on; the note says there is a new version.
  //   open: no verdict yet: both on.
  // A verdict without a head (sent before heads were recorded) counts as for the current head.
  function rowState(p, g) {
    if (p.state === 'merged' || p.state === 'closed') {
      return { phase: p.state, approve: false, changes: false, note: p.state === 'merged' ? 'Merged' : 'Closed without merging' };
    }
    if (!g) return { phase: 'open', approve: true, changes: true, note: '' };
    if (g.head && p.head && g.head !== p.head) {
      return { phase: 'new', approve: true, changes: true, note: 'New version since your verdict' };
    }
    if (g.verdict === 'approve') return { phase: 'approved', approve: false, changes: true, note: '' };
    return { phase: 'changes', approve: true, changes: true, note: '' };
  }

  // Whether a row still needs a verdict: open (none yet) or new (a new head since it).
  const needsVerdict = (s) => s.phase === 'open' || s.phase === 'new';

  return { key, latestVerdicts, rowState, needsVerdict };
});
