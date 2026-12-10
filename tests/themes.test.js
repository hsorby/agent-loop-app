// Unit tests for the theme contract (themes/README.md, themeload.js) and for every theme in themes/: node --test tests/themes.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../themeload.js');

const DIR = path.join(__dirname, '..', 'themes');
const themes = fs.readdirSync(DIR).filter((n) => fs.existsSync(path.join(DIR, n, 'theme.json')));
const meta = (n) => JSON.parse(fs.readFileSync(path.join(DIR, n, 'theme.json'), 'utf8'));
const filesIn = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? filesIn(path.join(dir, d.name)).map((f) => `${d.name}/${f}`) : [d.name]));

test('the hive is a theme, and the fallback', () => {
  assert.ok(themes.includes(T.FALLBACK) && T.FALLBACK === 'hive');
});

for (const name of themes) {
  const m = meta(name), dir = path.join(DIR, name);
  const code = Object.fromEntries(filesIn(dir).filter((f) => f.endsWith('.js')).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));

  test(`${name}: its theme.json passes the loader's checks, and lists every script and style in its folder`, () => {
    assert.equal(T.problem(m, name), null);
    assert.deepEqual([...m.scripts].sort(), Object.keys(code).sort(), 'every .js is a listed script, and every script is there');
    const css = filesIn(dir).filter((f) => f.endsWith('.css')).sort();
    assert.deepEqual([...(m.styles || [])].sort(), css);
  });

  test(`${name}: its scripts reach nothing of the app's but what the contract hands them`, () => {
    for (const [file, src] of Object.entries(code)) {
      const body = src.replace(/\/\/[^\n]*/g, '');                    // comments may name anything
      // No app module or global: LoopGrowth, LoopSessions, LoopSettings, LoopApp...; only its own LoopThemes.<name>.
      for (const m2 of body.matchAll(/\bLoop[A-Z]\w*/g)) assert.equal(m2[0], 'LoopThemes', `${file}: ${m2[0]}`);
      for (const m2 of body.matchAll(/LoopThemes\s*(?:\.\s*(\w+)|\[\s*'(\w+)'\s*\])/g)) {
        assert.equal(m2[1] || m2[2], name, `${file}: another theme's namespace`);
      }
      // Requires (for Node) only of its own files.
      for (const m2 of body.matchAll(/require\(\s*(['"`])([^'"`]*)\1\s*\)/g)) {
        assert.ok(/^\.\/[\w.-]+\.js$/.test(m2[2]) && m2[2].slice(2) in code, `${file}: require ${m2[2]}`);
      }
      assert.equal((body.match(/require\(/g) || []).length, [...body.matchAll(/require\(\s*['"`]\.\/[\w.-]+\.js['"`]\s*\)/g)].length, `${file}: a require of something else`);
      // Theme code runs with the app's token in this origin: no network, no storage but the api's, no code from strings.
      for (const bad of ['localStorage', 'sessionStorage', 'indexedDB', 'cookie', 'fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource',
        'sendBeacon', 'import(', 'importScripts', 'eval(', 'Function(', 'postMessage', 'opener', 'parent.', 'top.', '.src =', 'location']) {
        assert.ok(!body.includes(bad), `${file} uses ${bad}`);
      }
    }
  });

  test(`${name}: its entry has mount, update and unmount`, () => {
    const entry = require(path.join(dir, m.scripts.at(-1)));
    for (const k of ['mount', 'update', 'unmount']) assert.equal(typeof entry[k], 'function', k);
  });
}

test('the loader turns down a theme.json it cannot use, saying why', () => {
  const good = meta('hive');
  const bad = (change) => T.problem({ ...good, ...change }, 'hive');
  assert.equal(T.problem(good, 'hive'), null);
  assert.match(T.problem(null, 'hive'), /not a JSON object/);
  assert.match(T.problem(good, 'antfarm'), /names it "hive"/);
  assert.match(bad({ contract: 2 }), /contract 2, and this app speaks 1/);
  assert.match(bad({ scripts: [] }), /no scripts/);
  for (const f of ['../app.js', '/app.js', 'https://example.com/x.js', 'a/../../b.js']) assert.match(bad({ scripts: [f] }), /not a file in its folder/, f);
  assert.match(bad({ scripts: ['x.css'] }), /not \.js/);
  assert.match(bad({ vocabulary: { ...good.vocabulary, tab: '' } }), /lacks tab/);
  assert.match(bad({ vocabulary: { ...good.vocabulary, legend: [{ term: 'x', text: 'y', if: 'raining' }] } }), /legend/);
});

test('vocabulary: placeholders filled, and the legend\'s entries for what the picture has now', () => {
  assert.equal(T.fill('the queen ({director}) at {sunset}% {other}', { director: 'BOSS', sunset: 95 }), 'the queen (BOSS) at 95% {other}');
  const v = meta('hive').vocabulary;
  const terms = (flags) => T.legendOf(v, flags).map((e) => e.term);
  assert.ok(!terms({}).includes('Guard bee') && !terms({}).includes('Night') && terms({}).includes('Lit cells'));
  assert.ok(terms({ maintainer: true }).includes('Guard bee'));
  const night = T.legendOf(v, { held: true }).filter((e) => e.term === 'Night');
  assert.equal(night.length, 1);
  assert.match(night[0].text, /usage held/);
  assert.match(T.legendOf(v, { night_unheld: true }).find((e) => e.term === 'Night').text, /over \{sunset\}%/);
});
