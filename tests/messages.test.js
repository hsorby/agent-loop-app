// Unit tests for messages.js (what became of each message sent from a message box): node --test tests/messages.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../messages.js');

const f = (job, stamp) => `messages/${job}/${stamp}.json`;
const A = f('aaaa0001', '20261209T092150Z-wn9');
const B = f('aaaa0001', '20261209T213658Z-vft');
const C = f('aaaa0001', '20261209T222052Z-64k');
const OTHER = f('bbbb0002', '20261209T213301Z-bvb');
const paths = new Set([A, B, C, OTHER, 'messages/aaaa0001/20261209T222052Z-64k-0.png', 'messages/aaaa0001/notes.json',
  'state/message_receipts.json']);
const states = (xs) => xs.map((x) => x.state);

test('a session\'s messages, newest first, each with its receipt', () => {
  const got = M.sent(paths, 'aaaa0001', {
    [A]: { state: 'delivered', at: '2026-12-09T22:22:13+13:00' },
    [B]: { state: 'failed', why: 'a permission prompt is open' } }, 5);
  assert.deepEqual(got, [
    { path: C, sent: '2026-12-09T22:20:52Z', state: 'waiting', at: null, why: null },
    { path: B, sent: '2026-12-09T21:36:58Z', state: 'failed', at: null, why: 'a permission prompt is open' },
    { path: A, sent: '2026-12-09T09:21:50Z', state: 'delivered', at: '2026-12-09T22:22:13+13:00', why: null }]);
});

test('only this session\'s message files count: no images, no other files, no other session', () => {
  assert.deepEqual(M.sent(paths, 'aaaa0001', {}, 5).map((x) => x.path), [C, B, A]);
  assert.deepEqual(M.sent(paths, 'bbbb0002', {}, 5).map((x) => x.path), [OTHER]);
  assert.deepEqual(M.sent(paths, 'cccc0003', {}, 5), []);
});

test('the limit keeps the newest', () => {
  assert.deepEqual(M.sent(paths, 'aaaa0001', {}, 2).map((x) => x.path), [C, B]);
});

test('a message is listed by its first line; one with no text says it was images', () => {
  assert.equal(M.gist({ text: '  Do test 15 first.\nThen the plot.', images: [] }), 'Do test 15 first.');
  assert.equal(M.gist({ text: '', images: ['a-0.png'] }), '(images only)');
  assert.equal(M.gist({ kind: 'message' }), '');
});

test('no receipt: waiting, unless the receipts only name later messages', () => {
  assert.deepEqual(states(M.sent(paths, 'aaaa0001', {}, 5)), ['waiting', 'waiting', 'waiting']);   // a ledger with no receipts yet
  // The oldest receipt is another session's, sent between A and B: A's receipt is no longer kept.
  assert.deepEqual(states(M.sent(paths, 'aaaa0001', { [OTHER]: { state: 'delivered', at: 'x' } }, 5)), ['waiting', 'waiting', 'unknown']);
});
