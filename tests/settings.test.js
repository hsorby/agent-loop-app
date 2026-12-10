// Unit tests for settings.js (the store's settings.json) and the names it gives the sessions: node --test tests/settings.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../settings.js');
const H = require('../sessions.js');

test('no settings.json: every value is the default', () => {
  for (const raw of [null, undefined, 'not an object', []]) assert.deepEqual(S.merge(raw), S.DEFAULTS);
  assert.equal(S.collabViewer(S.merge(null)), 'https://hsorby.github.io/agent-loop-app/collab.html');
});

test('a partial settings.json keeps the defaults for what it leaves out, or gets wrong', () => {
  const s = S.merge({ owner: { name: 'Ada' }, sessions: { director: 'BOSS', implement_prefix: 7 }, app_url: '', extra: 1 });
  assert.deepEqual(s.owner, { name: 'Ada', github: S.DEFAULTS.owner.github });
  assert.deepEqual(s.sessions, { ...S.DEFAULTS.sessions, director: 'BOSS' });    // a number is not a prefix
  assert.equal(s.app_url, S.DEFAULTS.app_url);                                    // nor an empty string a URL
  assert.deepEqual(s.repos, S.DEFAULTS.repos);
  assert.ok(!('extra' in s));
});

test('a full settings.json is used as it is; the collab viewer sits next to the app', () => {
  const full = {
    owner: { name: 'Ada', github: 'ada' },
    repos: { store: 'ada/store', app: 'ada/app', collab_inbox: 'ada/inbox' },
    app_url: 'https://ada.github.io/app',
    sessions: { director: 'BOSS', merger: 'merger', maintenance: 'fixer', implement_prefix: 'BUILD-' },
    default_priority: 'low',
    theme: 'antfarm',
    seasons: [10, 60, 95],
  };
  assert.deepEqual(S.merge(full), full);
  assert.equal(S.collabViewer(S.merge(full)), 'https://ada.github.io/app/collab.html');   // with or without the slash
});

test('the sessions take the director, the implementer prefix and the default priority from the settings', () => {
  try {
    H.setSettings(S.merge({ sessions: { director: 'BOSS', implement_prefix: 'BUILD-' }, default_priority: 'low' }));
    assert.equal(H.roleOf({ name: 'BOSS' }), 'loop');
    assert.equal(H.roleOf({ name: 'LOOP' }), 'low');                              // only a name, now
    assert.equal(H.roleOf({ name: 'build-app' }), 'implement');
    assert.equal(H.roleOf({ name: 'IMPLEMENT-app' }), 'low');
    assert.equal(H.ROLE_TEXT.loop, 'BOSS');
    assert.equal(H.ROLE_TEXT.implement, 'BUILD');
  } finally {
    H.setSettings(S.merge(null));
  }
  assert.equal(H.roleOf({ name: 'LOOP' }), 'loop');
  assert.equal(H.roleOf({ name: 'IMPLEMENT-app' }), 'implement');
  assert.equal(H.roleOf({ name: 'cam-session' }), 'med');
  assert.deepEqual([H.ROLE_TEXT.loop, H.ROLE_TEXT.implement], ['LOOP', 'IMPLEMENT']);
});

test('the owner is the role "owner" and their note is owner_note; the names from before the store\'s migration are not', () => {
  assert.ok(S.isOwner('owner') && !S.isOwner('issue-triage-owl') && !S.isOwner(undefined));
  assert.equal(S.ownerNote({ owner_note: 'look' }), 'look');
  assert.equal(S.ownerNote({}), '');
  assert.ok(!S.isOwner('Hugh'));
  assert.equal(S.ownerNote({ hugh_note: 'old' }), '');
});

test('the theme is the hive unless settings.json names another', () => {
  assert.equal(S.DEFAULTS.theme, 'hive');
  assert.equal(S.merge(null).theme, 'hive');
  assert.equal(S.merge({ theme: 'antfarm' }).theme, 'antfarm');
  assert.equal(S.merge({ theme: '' }).theme, 'hive');
});

test('the seasons: three increasing percentages between 0 and 100, else 25, 50, 75; the snapshot\'s season follows them', () => {
  assert.deepEqual(S.merge(null).seasons, [25, 50, 75]);
  assert.deepEqual(S.merge({ seasons: [10, 60, 95] }).seasons, [10, 60, 95]);
  for (const bad of [[50, 25, 75], [25, 50], [25, 50, 75, 90], [0, 50, 75], [25, 50, 100], ['25', 50, 75], 'spring', { a: 1 }])
    assert.deepEqual(S.merge({ seasons: bad }).seasons, [25, 50, 75], JSON.stringify(bad));
  try {
    H.setSettings(S.merge({ seasons: [10, 60, 95] }));
    assert.equal(H.snapshot({ agents: [], usage: { pct: 40 } }).sky.season, 'summer');
    assert.deepEqual(H.snapshot({ agents: [], usage: { pct: 40 } }).sky.seasons, [10, 60, 95]);
    assert.equal(H.seasonOf(70), 'autumn');
  } finally {
    H.setSettings(S.merge(null));
  }
  assert.equal(H.seasonOf(70), 'autumn');
  assert.equal(H.seasonOf(40), 'summer');
  assert.equal(H.seasonOf(20), 'spring');
});
