// Unit tests for sessions.js (roles, moods, the sky, the theme snapshot): node --test tests/sessions.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../sessions.js');
const Settings = require('../settings.js');

const ag = (name, state = 'working', tokens = null, extra = {}) =>
  ({ name, state, running: true, ...(tokens == null ? {} : { week_tokens: { total: tokens } }), ...extra });
const AGENTS = [ag('LOOP', 'working', 9e6, { loop: true }), ag('HIGH-a', 'working', 2.5e7), ag('HIGH-b', 'blocked', 4e6, { items: ['Q-0001'] }),
  ag('MED-c', 'stalled', 3e5, { running: false }), ag('LOW-d', 'working', 1e6), ag('IMPLEMENT-e', 'working', 1.2e7), ag('cam-session', 'working', 2e5),
  ag('MED-f', 'working', 5e4, { running: false })];

test('roles: the director, implementers by their prefix, else the priority; each role its own colour', () => {
  assert.deepEqual(AGENTS.map((a) => S.roleOf(a)), ['loop', 'high', 'high', 'med', 'low', 'implement', 'med', 'med']);
  assert.equal(S.roleOf({ name: 'git-projects-2b' }), 'med');           // no priority stored, none in the name
  assert.equal(S.roleOf({ name: 'IMPLEMENTER' }), 'med');               // the prefix, with its dash
  assert.equal(new Set(['high', 'med', 'low', 'implement'].map((r) => S.COLOURS[r])).size, 4);
  // IMPLEMENT is blue and ranks after LOOP, before the priorities.
  assert.equal(S.COLOURS.implement, '#3f8fe0');
  assert.deepEqual(S.ROLE_ORDER, ['loop', 'implement', 'high', 'med', 'low']);
});

test('a stored priority beats the name and the status row; it sets the role and the order', () => {
  try {
    assert.equal(S.priorityOf({ name: 'cam-session', priority: 'low' }), 'low');      // the status row's
    S.setPriorities({ 'HIGH-a': { priority: 'low' }, 'cam-session': { priority: 'high' } });
    assert.equal(S.roleOf({ name: 'HIGH-a' }), 'low');
    assert.equal(S.roleOf({ name: 'cam-session', priority: 'low' }), 'high');
    assert.equal(S.roleOf({ name: 'IMPLEMENT-e' }), 'implement');                    // a role, whatever its priority
    const names = ['HIGH-a', 'cam-session', 'IMPLEMENT-e', 'MED-c'].sort((a, b) => S.roleRank({ name: a }) - S.roleRank({ name: b }));
    assert.deepEqual(names, ['IMPLEMENT-e', 'cam-session', 'MED-c', 'HIGH-a']);
  } finally {
    S.setPriorities({});
  }
});

test('a priority that is not high, med or low is passed over, so every session has a role with a colour and a rank', () => {
  try {
    S.setPriorities({ 'cam-session': { priority: 'urgent' } });
    assert.equal(S.priorityOf({ name: 'cam-session', priority: 'Medium' }), 'med');
    S.setSettings(Settings.merge({ default_priority: 'medium' }));
    assert.equal(S.roleOf({ name: 'git-projects-2b' }), 'med', 'a misspelt default falls back to med');
    S.setSettings(Settings.merge({ default_priority: 'low' }));
    assert.equal(S.roleOf({ name: 'git-projects-2b' }), 'low');
  } finally {
    S.setPriorities({});
    S.setSettings(Settings.merge(null));
  }
});

test('GOD and the triage owl are known by their names', () => {
  assert.ok(!S.isGod('Goddard') && !S.isGod('MED-god') && !S.isGod('badgers'), 'only badger, GOD or god-...');
  assert.ok(S.isGod('badger') && S.isGod('god-agent-efficiency-profiling'), 'its name since T-0445, and the old one');
  assert.ok(S.isOwl('owl') && S.isOwl('LOW-owl') && S.isOwl('issue-triage-owl') && !S.isOwl('bowling') && !S.isOwl('MED-issues'), 'issue-triage... or the word owl');
});

test('the sky: night while held or from 95% on; a lamp at night when overridden or a session was woken', () => {
  assert.equal(S.SUN_PCT, 95);
  assert.deepEqual(S.skyOf(null), { night: false, lamp: false, held: false, woken: [] });
  assert.deepEqual(S.skyOf({ pct: 94 }), { night: false, lamp: false, held: false, woken: [] });
  assert.deepEqual(S.skyOf({ pct: 95 }), { night: true, lamp: false, held: false, woken: [] });
  assert.deepEqual(S.skyOf({ pct: 96, override: true }), { night: true, lamp: true, held: false, woken: [] });
  assert.deepEqual(S.skyOf({ pct: 50, held: true, woken: ['HIGH-a'] }), { night: true, lamp: true, held: true, woken: ['HIGH-a'] });
});

test('weeklyUsage: the guard\'s figure first, else the /usage reading\'s weekly limit; stale over 2 h or when marked', () => {
  const now = Date.parse('2026-12-10T16:00:00+13:00') / 1000;
  const guard = { pct: 30, resets: 'Dec 15', at: now - 60, held: false, override: false };
  const status = { at: '2026-12-10T15:54:38+13:00', limits: [{ name: 'Session', pct: 4, resets: 'r5' },
    { name: 'Week (Fable)', pct: 41, resets: 'rf' }, { name: 'Week (all models)', pct: 25, resets: 'ra' }] };
  assert.deepEqual(S.weeklyUsage(guard, status, now), { ...guard, stale: false });
  assert.equal(S.weeklyUsage({ ...guard, at: now - S.USAGE_STALE_S - 1 }, status, now).stale, true);
  // No guard (no state/usage.json, or no pct): the reading's "Week (all models)", never held.
  const fb = { pct: 25, resets: 'ra', at: now - 322, held: false, override: false, source: 'status', stale: false };
  assert.deepEqual(S.weeklyUsage(null, status, now), fb);
  assert.deepEqual(S.weeklyUsage({ pct: null }, status, now), fb);
  assert.equal(S.weeklyUsage(null, { ...status, limits: status.limits.slice(0, 2) }, now).pct, 41, 'else the first Week limit');
  assert.equal(S.weeklyUsage(null, status, now + S.USAGE_STALE_S).stale, true, 'over 2 h old');
  assert.equal(S.weeklyUsage(null, { ...status, stale: 'no usage lines' }, now).stale, true, 'the reading says it is stale');
  assert.equal(S.weeklyUsage(null, { ...status, at: null }, now).stale, true, 'no time: stale');
  assert.equal(S.weeklyUsage(null, { ...status, limits: status.limits.slice(0, 1) }, now), null, 'no weekly limit');
  assert.equal(S.weeklyUsage(null, null, now), null);
});

test('resetAt: a /usage reset time in its zone, a time alone the next one, the year nearest now; null when unreadable', () => {
  const now = Date.parse('2026-12-10T18:00:00+13:00');                // Pacific/Auckland is on daylight time, +13
  const at = (s, n = now) => S.resetAt(s, n);
  assert.equal(at('Dec 10 at 7:50pm (Pacific/Auckland)'), Date.parse('2026-12-10T19:50:00+13:00'));
  assert.equal(at('Nov 23, 1:19pm (Pacific/Auckland)'), Date.parse('2026-11-23T13:19:00+13:00'));
  assert.equal(at('Jan 2 at 9am (Pacific/Auckland)'), Date.parse('2027-01-02T09:00:00+13:00'), 'next year, nearer now');
  assert.equal(at('Jun 2 at 9am (Pacific/Auckland)'), Date.parse('2027-06-02T09:00:00+12:00'), 'standard time, +12; 2027 is nearer');
  assert.equal(at('7:50pm (Pacific/Auckland)'), Date.parse('2026-12-10T19:50:00+13:00'), 'a time alone: today');
  assert.equal(at('5pm (Pacific/Auckland)'), Date.parse('2026-12-11T17:00:00+13:00'), 'a time alone, already past: tomorrow');
  assert.equal(at('Dec 10 at 7:50pm'), Date.UTC(2026, 11, 10, 19, 50), 'no zone: UTC');
  for (const bad of ['', null, 'soon', '7:50pm (Not/AZone)', 'Foo 3 at 1pm']) assert.equal(at(bad), null, String(bad));
});

test('sessionAhead: the 5-hour usage less the share of the window gone; null without a figure or a reset time', () => {
  const now = Date.parse('2026-12-10T18:00:00+13:00');
  const lim = (pct, resets = 'Dec 10 at 7:50pm (Pacific/Auckland)') => ({ name: 'Session', pct, resets });
  // 1 h 50 min left of 5 h: 3 h 10 min gone, 63.3%.
  assert.ok(Math.abs(S.sessionAhead(lim(80), now) - (80 - 100 * 190 / 300)) < 1e-9);
  assert.ok(S.sessionAhead(lim(40), now) < 0, 'behind the time');
  assert.ok(Math.abs(S.sessionAhead(lim(30, 'Dec 10 at 10pm (Pacific/Auckland)'), now) - 10) < 1e-9, '1 h of 5 gone');
  assert.equal(S.sessionAhead(lim(30, 'Dec 10 at 11:30pm (Pacific/Auckland)'), now), 30, 'a reset over 5 h away: no time gone');
  assert.equal(S.sessionAhead(lim(90, 'Dec 10 at 5pm (Pacific/Auckland)'), now), -10, 'a reset already past: all the time gone');
  assert.equal(S.sessionAhead(lim(50, 'soon'), now), null);
  assert.equal(S.sessionAhead({ name: 'Session', pct: null, resets: 'x' }, now), null);
  assert.equal(S.sessionAhead(null, now), null);
  assert.equal(S.WINDOW_MS, 5 * 3600 * 1000);
});

test('seasonOf: spring up to the first bound, summer, autumn, then winter from the last; null with no figure', () => {
  assert.deepEqual(S.SEASONS, ['spring', 'summer', 'autumn', 'winter']);
  const at = (pct, b) => S.seasonOf(pct, b);
  assert.deepEqual([0, 24.9, 25, 49, 50, 74, 75, 100, 120].map((p) => at(p)),
    ['spring', 'spring', 'summer', 'summer', 'autumn', 'autumn', 'winter', 'winter', 'winter']);
  assert.deepEqual([9, 10, 60, 95].map((p) => at(p, [10, 60, 95])), ['spring', 'summer', 'autumn', 'winter']);
  assert.equal(at(null), null);
});

test('pathMessages: a pair\'s count, how many each way, and its messages newest first', () => {
  const msgs = { messages: [{ at: '2026-11-23T01:00:00Z', from: 'LOOP', to: 'HIGH-a', text: 'first' },
    { at: '2026-11-23T02:00:00Z', from: 'HIGH-a', to: 'LOOP', text: 'second' },
    { at: '2026-11-23T03:00:00Z', from: 'LOOP', to: 'HIGH-a', text: 'third' },
    { at: '2026-11-23T04:00:00Z', from: 'LOW-d', to: 'HIGH-a', text: 'elsewhere' }],
  pairs: [{ a: 'HIGH-a', b: 'LOOP', count: 3 }] };
  const p = S.pathMessages(msgs, 'HIGH-a', 'LOOP');
  assert.deepEqual([p.count, p.ab, p.ba], [3, 1, 2]);
  assert.deepEqual(p.msgs.map((m) => m.text), ['third', 'second', 'first']);
  assert.equal(S.pathMessages(null, 'a', 'b').count, 0);
});

test('the snapshot: sessions in the app\'s order with their role, mood, tokens and flags', () => {
  const sn = S.snapshot({ agents: [...AGENTS, ag('LOW-z', 'stalled', null, { idle_with_work: ['T-0001'] })] });
  assert.deepEqual(sn.sessions.map((s) => s.name),
    ['LOOP', 'IMPLEMENT-e', 'HIGH-b', 'HIGH-a', 'cam-session', 'MED-c', 'MED-f', 'LOW-d', 'LOW-z'], 'by role, then blocked, working, quiet, then name');
  const by = new Map(sn.sessions.map((s) => [s.name, s]));
  assert.deepEqual(by.get('HIGH-a'), { name: 'HIGH-a', role: 'high', mood: 'working', tokens: 2.5e7, idle: false, ghost: false, asleep: null });
  assert.deepEqual([by.get('MED-f').mood, by.get('LOW-z').tokens, by.get('LOW-z').idle], ['quiet', null, true]);
  assert.deepEqual(sn.colours, S.COLOURS);
  assert.deepEqual([sn.maintainer, sn.profiler, sn.triage, sn.tree, sn.branchNames], [null, null, null, null, false]);
  assert.deepEqual(sn.tasks, { total: 0, queued: [] });
  assert.deepEqual(sn.sky, { night: false, lamp: false, held: false, sunset: 95, season: null, seasons: [25, 50, 75], weekly: null, session: null });
  assert.doesNotThrow(() => JSON.stringify(sn), 'plain data');
});

test('the snapshot: the maintainer, GOD and the owl apart from the sessions, their messages left out; ghosts from messages', () => {
  const agents = [...AGENTS, ag('maintenance'), ag('GOD', 'stalled'), ag('issue-triage-owl')];
  const messages = { pairs: [{ a: 'HIGH-a', b: 'LOOP', count: 3 }, { a: 'maintenance', b: 'MED-c', count: 4 }, { a: 'GOD', b: 'LOOP', count: 1 },
    { a: 'issue-triage-owl', b: 'LOOP', count: 2 }, { a: 'IMPLEMENT-e', b: 'ghost-agent', count: 1 }, { a: 'LOOP', b: 'LOOP', count: 2 },
    { a: 'LOW-d', b: 'MED-c', count: 0 }] };
  const sn = S.snapshot({ agents, messages, maintainer: { name: 'maintenance', at: 'MED-c', why: 'stuck', source: 'said' } });
  const names = sn.sessions.map((s) => s.name);
  for (const n of ['maintenance', 'GOD', 'issue-triage-owl']) assert.ok(!names.includes(n), `${n} is no session`);
  assert.deepEqual([sn.maintainer, sn.profiler, sn.triage], [{ name: 'maintenance', at: 'MED-c' }, { name: 'GOD' }, { name: 'issue-triage-owl' }]);
  assert.deepEqual(sn.messages, [{ a: 'HIGH-a', b: 'LOOP', count: 3 }, { a: 'IMPLEMENT-e', b: 'ghost-agent', count: 1 }],
    'no pair with them, with itself or with no messages');
  assert.deepEqual(sn.sessions.find((s) => s.name === 'ghost-agent'), { name: 'ghost-agent', role: 'med', mood: 'quiet', tokens: null, idle: false, ghost: true, asleep: null });
  // Without usage.maintainer the maintainer is a session like any other.
  assert.ok(S.snapshot({ agents, messages }).sessions.some((s) => s.name === 'maintenance'));
});

test('the snapshot: tasks queued by session (with its role), and the sky from the weekly and 5-hour usage', () => {
  const sn = S.snapshot({ agents: AGENTS, food: { total: 6.2, per_session: { 'LOW-d': 2, 'HIGH-a': 3, 'not-in-the-hive': 1 } },
    usage: { pct: 40, stale: true }, session: { name: 'Session', pct: 70 } });
  assert.deepEqual(sn.tasks, { total: 6, queued: [{ for: 'HIGH-a', role: 'high', count: 3 }, { for: 'LOW-d', role: 'low', count: 2 },
    { for: 'not-in-the-hive', role: 'med', count: 1 }] });
  assert.deepEqual(sn.sky, { night: false, lamp: false, held: false, sunset: 95, season: 'summer', seasons: [25, 50, 75],
    weekly: { pct: 40, stale: true }, session: { pct: 70, ahead: null } });
  assert.deepEqual(S.snapshot({ agents: AGENTS, session: { pct: 70, ahead: 12.5, resets: 'x' } }).sky.session, { pct: 70, ahead: 12.5 });
  assert.equal(S.snapshot({ agents: AGENTS }).sky.season, null, 'no weekly figure: no season');
});

test('the snapshot: asleep only while the usage hold is on (a woken, working session is awake); null otherwise', () => {
  const held = S.snapshot({ agents: AGENTS, usage: { pct: 60, held: true, woken: ['HIGH-a', 'MED-c'] } });
  const asleep = Object.fromEntries(held.sessions.map((s) => [s.name, s.asleep]));
  assert.deepEqual([asleep['HIGH-a'], asleep['MED-c'], asleep['LOW-d']], [false, true, true], 'woken and working: awake; woken but quiet: asleep');
  assert.ok(held.sky.night && held.sky.held && held.sky.lamp);
  // By day, and at night past 95% with no hold, no session is asleep or awake: the info line says neither.
  for (const usage of [null, { pct: 50 }, { pct: 97 }]) {
    assert.ok(S.snapshot({ agents: AGENTS, usage }).sessions.every((s) => s.asleep === null), JSON.stringify(usage));
  }
});

test('godEntries: GOD\'s latest profile, its open questions and its other open content, newest first', () => {
  const it = (id, kind, from, title, status = 'open', created = '2026-11-27T10:00', category = kind === 'question' ? null : 'content') =>
    ({ id, kind, from: { name: from, job: null }, title, status, created, category });
  const items = [it('C-0025', 'review', 'GOD', 'Agent setup profile: tokens', 'open', '2026-11-27T15:02'),
    it('C-0040', 'review', 'GOD', 'Draft: shorter CLAUDE.md', 'open', '2026-11-27T15:33'),
    it('C-0010', 'review', 'GOD', 'Old profile', 'closed', '2026-11-20T09:00'),
    it('Q-0093', 'question', 'GOD', 'Apply the shorter files?', 'open', '2026-11-27T15:33'),
    it('Q-0090', 'question', 'GOD', 'Which findings?', 'answered'),
    it('Q-0094', 'question', 'god-agent-efficiency-profiling', 'From its session name', 'open', '2026-11-27T16:00'),
    it('R-0001', 'review', 'GOD', 'A PR profile', 'open', '2026-11-27T17:00', 'pr'),
    it('Q-0001', 'question', 'HIGH-a', 'Not GOD\'s')];
  const g = S.godEntries(items, 'god-agent-efficiency-profiling');
  assert.equal(g.profile.id, 'C-0025', 'the newest content titled profile, not a PR review');
  assert.deepEqual(g.questions.map((x) => x.id), ['Q-0094', 'Q-0093']);
  assert.deepEqual(g.open.map((x) => x.id), ['C-0040']);
  assert.equal(S.godEntries([it('C-0002', 'review', 'GOD', 'Notes')]).profile.id, 'C-0002', 'no profile: its newest content');
  assert.deepEqual(S.godEntries([]), { profile: null, questions: [], open: [] });
});

test('the login block: missing or partial is not expired; the sessions and since are kept', () => {
  const none = { expired: false, since: null, sessions: [], expiresAt: null };
  assert.deepEqual(S.loginOf({}), none);
  assert.deepEqual(S.loginOf(null), none);
  assert.deepEqual(S.loginOf({ login: { expired: 'yes', sessions: 'a', since: 'soon', expires_at: 7 } }), none);
  const l = S.loginOf({ login: { expired: true, since: '2026-12-10T03:00:00Z', sessions: ['merge-coordinator', '', 7, 'LOOP'],
    expires_at: null } });
  assert.deepEqual(l, { expired: true, since: '2026-12-10T03:00:00Z', sessions: ['merge-coordinator', 'LOOP'], expiresAt: null });
});

test('the renew warning: within three days of expires_at, not once expired', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  const at = (days, expired = false) => ({ expired, since: null, sessions: [], expiresAt: new Date(now + days * 864e5).toISOString() });
  assert.equal(S.loginSoon(at(5), now), null, 'five days away: nothing yet');
  assert.equal(S.loginSoon(at(3), now), 'The Claude login expires in 3 days.');
  assert.equal(S.loginSoon(at(2.2), now), 'The Claude login expires in 3 days.', 'days round up');
  assert.equal(S.loginSoon(at(1.5), now), 'The Claude login expires in 2 days.');
  assert.equal(S.loginSoon(at(0.3), now), 'The Claude login expires within a day.');
  assert.equal(S.loginSoon(at(-0.1), now), 'The Claude login has run out.', 'past it, before the store sees a stop');
  assert.equal(S.loginSoon(at(1, true), now), null, 'expired: the expired banner says it instead');
  assert.equal(S.loginSoon(S.loginOf({}), now), null, 'no expires_at');
});

test('the login banner: how many sessions stopped and /login; none when not expired', () => {
  assert.equal(S.loginHeadline(S.loginOf({})), null);
  assert.equal(S.loginHeadline({ expired: true, since: null, sessions: ['a'] }), '1 session stopped: the Claude login expired.');
  assert.equal(S.loginHeadline({ expired: true, since: null, sessions: ['a', 'b'] }), '2 sessions stopped: the Claude login expired.');
  assert.match(S.loginHeadline({ expired: true, since: null, sessions: [] }), /^Sessions stopped:/);
  assert.match(S.LOGIN_FIX, /\/login/);
});

test('a row stopped by the login is known by its why', () => {
  assert.equal(S.loginStopped({ state: 'stalled', why: 'login expired' }), true);
  assert.equal(S.loginStopped({ state: 'stalled', why: ' Login Expired ' }), true);
  assert.equal(S.loginStopped({ state: 'blocked', why: 'waiting on Q-0001' }), false);
  assert.equal(S.loginStopped({}), false);
});

test('one notification per expiry, keyed on since', () => {
  const a = { expired: true, since: '2026-12-10T03:00:00Z', sessions: ['x'] };
  assert.equal(S.loginNotify(a, null), true, 'a new expiry');
  assert.equal(S.loginNotify(a, S.loginKey(a)), false, 'the same expiry again: no second one');
  assert.equal(S.loginNotify({ ...a, sessions: ['x', 'y'] }, S.loginKey(a)), false, 'more sessions, same expiry');
  assert.equal(S.loginNotify({ ...a, since: '2026-12-11T01:00:00Z' }, S.loginKey(a)), true, 'a later expiry');
  assert.equal(S.loginNotify({ expired: false, since: null, sessions: [] }, null), false, 'not expired');
  assert.equal(S.loginKey({ expired: true, since: null, sessions: [] }), 'expired', 'no since: still one key');
});
