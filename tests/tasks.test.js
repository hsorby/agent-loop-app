// Unit tests for tasks.js (the Tasks tab's logic): node --test tests/tasks.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../tasks.js');

const PR = 'https://github.com/acme/WebApp/pull/424';
const items = [
  { id: 'Q-0001', kind: 'question', section: 'question', links: [] },
  { id: 'R-0091', kind: 'review', section: 'answered', links: [] },
  { id: 'R-0099', kind: 'review', section: 'pr', links: [`${PR}/files`] },
];
const tasks = [{ id: 'T-0041', for: 'IMPLEMENT-x', status: 'doing' },
  { id: 'T-0050', for: 'merge-coordinator', status: 'waiting', pr: 'https://github.com/acme/CAM/pull/89' }];
const w = (on) => T.waitOf({ status: 'waiting', waiting_on: on }, items, tasks);

test('only an open, unanswered loop item is waiting on the owner', () => {
  assert.deepEqual(w('Q-0001'), { kind: 'item', on: 'Q-0001', owner: true, answered: false });
  assert.deepEqual(w('R-0091'), { kind: 'item', on: 'R-0091', owner: false, answered: true });      // approved already
  assert.equal(w('C-0404').owner, false);                                                         // not in the index
  assert.deepEqual(w(''), { kind: 'none', on: '', owner: false });                                  // "waiting", not "the owner"
});

test('a PR names the open review item that covers it; a task names its session; anything else is text', () => {
  assert.deepEqual(w(PR), { kind: 'pr', on: PR, owner: false, repo: 'WebApp', n: '424', review: 'R-0099' });
  assert.equal(w('https://github.com/o/r/pull/7').review, null);
  assert.deepEqual(w('T-0041'), { kind: 'task', on: 'T-0041', owner: false, session: 'IMPLEMENT-x', merge: null });
  assert.equal(w('T-0050').merge, 'CAM #89');                                                      // a merge task
  assert.deepEqual(w('CI on #424'), { kind: 'text', on: 'CI on #424', owner: false });
});

test('agents are grouped under their live state; todo reads as queued', () => {
  const rows = [{ name: 'A', state: 'working' }, { name: 'B', state: 'blocked', items: ['Q-0001'] },
    { name: 'C', state: 'blocked', items: [], why: 'permission prompt in the session' }, { name: 'D', state: 'stalled', why: 'idle: parked until asked' }];
  assert.deepEqual(T.agentState('A', rows), { key: 'working', label: 'working now', interactive: false });
  assert.deepEqual(T.agentState('B', rows), { key: 'blocked', label: 'blocked on Q-0001', interactive: false });
  assert.deepEqual(T.agentState('C', rows), { key: 'blocked', label: 'blocked: permission prompt in the session', interactive: false });
  assert.deepEqual(T.agentState('D', rows), { key: 'idle', label: 'idle: parked until asked', interactive: false });
  assert.equal(T.STATUS_LABEL.todo, 'queued');
  assert.deepEqual(T.GROUPS.map(([k]) => k), ['working', 'blocked', 'idle', 'untracked']);
});

test('a session with no status row is not tracked, not idle; an interactive row says so', () => {
  assert.deepEqual(T.agentState('E', []), { key: 'untracked', label: 'not tracked', interactive: false });
  assert.deepEqual(T.agentState('V', [{ name: 'V', state: 'working', kind: 'interactive' }]),
    { key: 'working', label: 'working now', interactive: true });
});

test('a doing task whose agent is idle is flagged; not when working, blocked, untracked, or not doing', () => {
  const st = (key) => ({ key });
  assert.equal(T.idleDoing({ status: 'doing' }, st('idle')), true);
  for (const k of ['working', 'blocked', 'untracked']) assert.equal(T.idleDoing({ status: 'doing' }, st(k)), false, k);
  for (const s of ['todo', 'waiting', 'done']) assert.equal(T.idleDoing({ status: s }, st('idle')), false, s);
});
