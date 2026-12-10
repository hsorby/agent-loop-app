// Unit tests for bundles.js (a PR-review bundle's rows: what Approve and Changes do): node --test tests/bundles.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../bundles.js');

const row = (extra = {}) => ({ repo: 'agent-loop-app', pr: 16, head: 'd3ab0b8', class: 'high', ...extra });
const sent = (verdict, head = 'd3ab0b8') => ({ verdict, text: '', at: '2026-12-11T00:00:00Z', head });

test('latestVerdicts: each PR\'s latest verdict, with the head it was sent for (null in older answers)', () => {
  const answers = [
    { at: 't1', prs: [{ repo: 'A', pr: 1, verdict: 'changes', text: 'fix x', head: 'aaa' }, { repo: 'A', pr: 2, verdict: 'approve' }] },
    null,
    { at: 't2', prs: [{ repo: 'A', pr: 1, verdict: 'approve', head: 'bbb' }, { repo: 'A', pr: 3, verdict: null }] },
  ];
  assert.deepEqual(B.latestVerdicts(answers), {
    'A#1': { verdict: 'approve', text: '', at: 't2', head: 'bbb' },
    'A#2': { verdict: 'approve', text: '', at: 't1', head: null },
  });
  assert.deepEqual(B.latestVerdicts([]), {});
});

test('a PR\'s key is the same with the repo\'s owner or without it', () => {
  assert.equal(B.key({ repo: 'hsorby/agent-loop-app', pr: 16 }), B.key({ repo: 'agent-loop-app', pr: 16 }));
  assert.notEqual(B.key({ repo: 'agent-loop-app', pr: 16 }), B.key({ repo: 'agent-loop-app', pr: 15 }));
  const v = B.latestVerdicts([{ at: 't', prs: [{ repo: 'agent-loop-app', pr: 16, verdict: 'approve' }] }]);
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
    const s = B.rowState(row({ head: 'ab54c64' }), sent(v, '87169a5'));
    assert.deepEqual(s, { phase: 'new', approve: true, changes: true, note: 'New version since your verdict' });
    assert.ok(B.needsVerdict(s));
  }
});
