// Unit tests for bundles.js (a PR-review bundle's rows: what Approve and Changes do): node --test tests/bundles.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../bundles.js');

const row = (extra = {}) => ({ repo: 'agent-loop-app', pr: 16, head: 'd3ab0b8', class: 'high', ...extra });
const sent = (verdict, head = 'd3ab0b8', stale = false) => ({ verdict, text: '', at: '2026-12-11T00:00:00Z', head, stale });

test('latestVerdicts: each PR\'s latest verdict, with the head it was sent for (null in older answers)', () => {
  const answers = [
    { at: 't1', prs: [{ repo: 'A', pr: 1, verdict: 'changes', text: 'fix x', head: 'aaa' }, { repo: 'A', pr: 2, verdict: 'approve' }] },
    null,
    { at: 't2', prs: [{ repo: 'A', pr: 1, verdict: 'approve', head: 'bbb' }, { repo: 'A', pr: 3, verdict: null }] },
  ];
  const rows = [{ repo: 'A', pr: 1, head: 'bbb' }, { repo: 'A', pr: 2, head: 'ccc' }];
  assert.deepEqual(B.latestVerdicts(answers, rows), {
    'A#1': { verdict: 'approve', text: '', at: 't2', head: 'bbb', stale: false },
    'A#2': { verdict: 'approve', text: '', at: 't1', head: null, stale: false },
  });
  assert.deepEqual(B.latestVerdicts([], rows), {});
  assert.deepEqual(B.latestVerdicts(answers, []), {}, 'only PRs in the bundle');
});

test('a PR\'s key is the same with the repo\'s owner or without it', () => {
  assert.equal(B.key({ repo: 'hsorby/agent-loop-app', pr: 16 }), B.key({ repo: 'agent-loop-app', pr: 16 }));
  assert.notEqual(B.key({ repo: 'agent-loop-app', pr: 16 }), B.key({ repo: 'agent-loop-app', pr: 15 }));
  const v = B.latestVerdicts([{ at: 't', prs: [{ repo: 'agent-loop-app', pr: 16, verdict: 'approve' }] }], [row({ repo: 'hsorby/agent-loop-app' })]);
  assert.equal(v[B.key({ repo: 'hsorby/agent-loop-app', pr: 16 })].verdict, 'approve');
});

test('no verdict yet: both buttons on, nothing to say', () => {
  assert.deepEqual(B.rowState(row(), null), { phase: 'open', approve: true, changes: true, note: '' });
  assert.ok(B.needsVerdict(B.rowState(row(), null)));
});

test('Approve sent for the current head: Approve off (sent), Changes still on while the PR is open', () => {
  const s = B.rowState(row(), sent('approve'));
  assert.deepEqual(s, { phase: 'approved', approve: false, changes: true, note: '' });
  assert.ok(!B.needsVerdict(s));
  // An answer from before heads were recorded counts as for the current head.
  assert.equal(B.rowState(row(), sent('approve', null)).phase, 'approved');
  // A row without a head (an older bundle) likewise.
  assert.equal(B.rowState(row({ head: undefined }), sent('approve')).phase, 'approved');
});

test('Changes sent for the current head: both on (approve now, or ask for more)', () => {
  assert.deepEqual(B.rowState(row(), sent('changes')), { phase: 'changes', approve: true, changes: true, note: '' });
});

test('merged or closed: both off, the row says so, whatever was sent', () => {
  for (const g of [null, sent('approve'), sent('changes'), sent('approve', 'old1234')]) {
    assert.deepEqual(B.rowState(row({ state: 'merged' }), g), { phase: 'merged', approve: false, changes: false, note: 'Merged' });
    assert.deepEqual(B.rowState(row({ state: 'closed' }), g), { phase: 'closed', approve: false, changes: false, note: 'Closed without merging' });
  }
  assert.ok(!B.needsVerdict(B.rowState(row({ state: 'merged' }), null)));
  assert.equal(B.rowState(row({ state: 'open' }), null).phase, 'open', 'only merged and closed lock a row');
});

test('a new head since the verdict: both on again, "new version since your verdict"', () => {
  for (const v of ['approve', 'changes']) {
    const p = row({ head: 'ab54c64' });
    const g = B.latestVerdicts([{ at: 't', prs: [{ ...p, head: '87169a5', verdict: v }] }], [p])[B.key(p)];
    assert.ok(g.stale);
    const s = B.rowState(p, g);
    assert.deepEqual(s, { phase: 'new', approve: true, changes: true, note: 'New version since your verdict' });
    assert.ok(B.needsVerdict(s));
  }
});

// Store #28 (Q-0034): a verdict counts only for the row's current head or a head the merge coordinator carried
// (row.carry); a verdict without a head counts unless sent before the row's head last changed (row.head_since).
const prs = [
  { repo: 'CA', pr: 650, head: 'aaa2222', head_since: '2026-01-02T00:00:00Z' },
  { repo: 'CA', pr: 651, head: 'bbb2222', head_since: '2026-01-02T00:00:00Z', carry: ['bbb1111'] },
  { repo: 'CA', pr: 652, head: 'ccc2222', head_since: '2026-01-02T00:00:00Z' },
  { repo: 'CA', pr: 653, head: 'ddd1111' },
];
const oldAnswer = { at: '2026-01-01T00:00:00Z', choice: 'Reviewed: fine',
  prs: [{ repo: 'CA', pr: 650, head: 'aaa1111', verdict: 'approve' }, { repo: 'CA', pr: 651, head: 'bbb1111', verdict: 'approve' }] };

test('a verdict on an old head counts only when carried; a headless one only after the head changed', () => {
  const v = B.latestVerdicts([oldAnswer], prs);
  const phase = (n) => B.rowState(prs.find((p) => p.pr === n), v[`CA#${n}`]).phase;
  assert.equal(phase(650), 'new', 'approved on aaa1111, the row is now on aaa2222 and nothing carried it');
  assert.equal(phase(651), 'approved', 'bbb1111 was carried to bbb2222');
  assert.equal(phase(652), 'new', 'the overall "Reviewed: fine" was sent before 652 got its new head');
  assert.equal(phase(653), 'approved', 'the overall "Reviewed: fine" approves a row whose head never changed');
  assert.equal(v['CA#652'].verdict, 'approve', 'the stale verdict is still shown, for an earlier version');
  // Sent after the head changed, a headless verdict counts.
  const later = B.latestVerdicts([oldAnswer, { at: '2026-01-03T00:00:00Z', prs: [{ repo: 'CA', pr: 652, verdict: 'changes' }] }], prs);
  assert.equal(B.rowState(prs[2], later['CA#652']).phase, 'changes');
});

test('heads match full or abbreviated', () => {
  const p = { repo: 'CA', pr: 1, head: 'abc1234def5678' };
  const v = B.latestVerdicts([{ at: 't', prs: [{ repo: 'CA', pr: 1, head: 'abc1234', verdict: 'approve' }] }], [p]);
  assert.equal(B.rowState(p, v['CA#1']).phase, 'approved');
});
