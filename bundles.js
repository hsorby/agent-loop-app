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

  // Whether two commit ids, full or abbreviated, name the same commit.
  const headsMatch = (a, b) => {
    a = String(a || '').toLowerCase();
    b = String(b || '').toLowerCase();
    return !!(a && b) && (a.startsWith(b) || b.startsWith(a));
  };

  // Whether verdict g ({head, at}) counts for bundle row p, as `loop` decides (verdict_counts): its head is the row's
  // head or one the merge coordinator carried forward (p.carry, set by `loop update --carry`). A verdict without a
  // head (the overall "Reviewed: fine", answers from before the app sent heads) counts unless it was sent before the
  // row's head last changed (p.head_since).
  function verdictCounts(p, g) {
    if (g.head) return !p.head || [p.head, ...(p.carry || [])].some((h) => headsMatch(g.head, h));
    return !p.head_since || !g.at || Date.parse(g.at) >= Date.parse(p.head_since);
  }

  // The answer's overall choice that approves every bundled PR without a verdict yet (`loop` OVERALL_FINE).
  const OVERALL_FINE = 'Reviewed: fine';

  // Each bundled PR's latest verdict over the answers sent (oldest first), as `loop` counts them (bundle_verdicts):
  // {key: {verdict, text, at, head, stale}}. head: the PR's head when the verdict was sent (null in answers from
  // before the app recorded it, and for the overall "Reviewed: fine", which approves each PR with no verdict that
  // counts yet). A PR whose verdicts all stopped counting (verdictCounts: a new head) gets its latest one with
  // stale: true. prs: the bundle's rows (item.json bundle.prs).
  function latestVerdicts(answers, prs) {
    const rows = {};
    for (const p of prs || []) rows[key(p)] = p;
    const counted = {}, last = {};
    for (const a of answers || []) {
      if (!a) continue;
      const sent = ((a.prs) || []).filter((r) => r.verdict);
      if (a.choice === OVERALL_FINE) {
        const have = new Set([...Object.keys(counted), ...sent.map(key)]);
        sent.push(...(prs || []).filter((p) => !have.has(key(p))).map((p) => ({ repo: p.repo, pr: p.pr, verdict: 'approve' })));
      }
      for (const r of sent) {
        const k = key(r), g = { verdict: r.verdict, text: r.text || '', at: a.at, head: r.head || null };
        if (!rows[k]) continue;
        last[k] = { ...g, stale: true };
        if (verdictCounts(rows[k], g)) counted[k] = { ...g, stale: false };
      }
    }
    return { ...last, ...counted };
  }

  // A bundle row's state, from its PR (p: the bundle row; p.state "merged" or "closed" once the merge coordinator
  // records it, left out while open) and its latest verdict g (or null) -> {phase, approve, changes, note}:
  //   merged | closed: both buttons off; the note says so.
  //   approved: Approve was sent for the PR's current head: Approve off (shown as sent), Changes still on.
  //   changes: Changes was sent for the current head: both on (Approve, or more changes).
  //   new: the verdict no longer counts (g.stale: a new head since, not carried): both on; the note says there is a
  //        new version.
  //   open: no verdict yet: both on.
  function rowState(p, g) {
    if (p.state === 'merged' || p.state === 'closed') {
      return { phase: p.state, approve: false, changes: false, note: p.state === 'merged' ? 'Merged' : 'Closed without merging' };
    }
    if (!g) return { phase: 'open', approve: true, changes: true, note: '' };
    if (g.stale) {
      return { phase: 'new', approve: true, changes: true, note: 'New version since your verdict' };
    }
    if (g.verdict === 'approve') return { phase: 'approved', approve: false, changes: true, note: '' };
    return { phase: 'changes', approve: true, changes: true, note: '' };
  }

  // Whether a row still needs a verdict: open (none yet) or new (a new head since it).
  const needsVerdict = (s) => s.phase === 'open' || s.phase === 'new';

  return { key, verdictCounts, latestVerdicts, rowState, needsVerdict };
});
