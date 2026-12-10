// Loads the Hive tab's theme (themes/<name>/, the contract in themes/README.md): checks its theme.json, adds its styles
// and scripts to the page, and hands back its entry (mount, update, unmount) and its vocabulary. A theme that is
// missing, broken or made for another contract falls back to the hive, with a notice saying why. Loaded in the browser
// (window.LoopThemeLoad) and by Node (tests: the checks only).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoopThemeLoad = api;
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const CONTRACT = 1;
  const FALLBACK = 'hive';
  // The words every theme's vocabulary gives (themes/README.md, "Vocabulary").
  const WORDS = ['tab', 'hint', 'director', 'session', 'maintainer', 'profiler', 'triage', 'triage_agent', 'triage_short', 'tasks', 'tasks_tab'];
  const LEGEND_IF = ['maintainer', 'profiler', 'triage', 'held', 'night_unheld', 'lamp'];
  // A theme's name, and each file it lists: plain names inside its folder (no "..", no absolute path, no URL).
  const NAME = /^[a-z0-9][a-z0-9_-]*$/;
  const FILE = /^(?!.*\.\.)[A-Za-z0-9_-][A-Za-z0-9_./-]*$/;

  // Why theme.json `meta` (for the theme folder `name`) cannot be used, or null when it can.
  function problem(meta, name) {
    if (!meta || typeof meta !== 'object') return 'its theme.json is not a JSON object';
    if (meta.name !== name) return `its theme.json names it "${meta.name}"`;
    if (meta.contract !== CONTRACT) return `it is made for theme contract ${meta.contract}, and this app speaks ${CONTRACT}`;
    if (!Array.isArray(meta.scripts) || !meta.scripts.length) return 'its theme.json lists no scripts';
    for (const f of [...meta.scripts, ...(meta.styles || [])]) {
      if (typeof f !== 'string' || !FILE.test(f)) return `"${f}" is not a file in its folder`;
    }
    if (!meta.scripts.every((f) => f.endsWith('.js')) || !(meta.styles || []).every((f) => f.endsWith('.css'))) return 'a script is not .js or a style not .css';
    const v = meta.vocabulary;
    if (!v || typeof v !== 'object') return 'its theme.json has no vocabulary';
    const missing = WORDS.filter((k) => typeof v[k] !== 'string' || !v[k]);
    if (missing.length) return `its vocabulary lacks ${missing.join(', ')}`;
    if (!Array.isArray(v.legend) || v.legend.some((e) => !e || typeof e.term !== 'string' || (!e.roles && typeof e.text !== 'string')
      || (e.if != null && !LEGEND_IF.includes(e.if)))) return 'its vocabulary\'s legend is not a list of {term, text or roles, if}';
    return null;
  }

  // text with each {key} replaced by vars[key] (unknown keys are left as they are).
  const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));

  // The legend entries to show, given which parts the scene has now (flags: {maintainer, profiler, triage, held,
  // night_unheld, lamp}).
  const legendOf = (vocab, flags) => vocab.legend.filter((e) => e.if == null || flags[e.if]);

  // ---------------------------------------------------------------- the browser

  const loaded = new Map();                  // name -> promise of {name, meta, theme, vocab}
  function addScript(src) {
    return new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => fail(new Error(`${src} did not load`));
      document.head.append(s);
    });
  }
  async function loadOne(name) {
    if (!NAME.test(name)) throw new Error(`"${name}" is not a theme name`);
    const base = `themes/${name}/`;
    const res = await fetch(base + 'theme.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`there is no theme "${name}"`);
    const meta = await res.json().catch(() => null);
    const why = problem(meta, name);
    if (why) throw new Error(`theme "${name}" cannot be used: ${why}`);
    for (const css of meta.styles || []) {
      document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: base + css, className: `theme-css theme-${name}` }));
    }
    for (const js of meta.scripts) await addScript(base + js);       // in order: each may use the ones before it
    const theme = ((self.LoopThemes || {})[name] || {}).theme;
    if (!theme || !['mount', 'update', 'unmount'].every((k) => typeof theme[k] === 'function')) {
      throw new Error(`theme "${name}" has no entry with mount, update and unmount (LoopThemes.${name}.theme)`);
    }
    return { name, meta, theme, vocab: meta.vocabulary };
  }
  // The theme `name`, loaded once: {name, meta, theme, vocab, notice (why another theme was loaded in its place, or null)}.
  async function load(name) {
    const want = name || FALLBACK;
    if (!loaded.has(want)) loaded.set(want, loadOne(want));
    try {
      return { ...(await loaded.get(want)), notice: null };
    } catch (err) {
      loaded.delete(want);                    // try again on the next load (the file may be fixed)
      if (want === FALLBACK) throw err;
      return { ...(await load(FALLBACK)), notice: `${err.message}: showing the ${FALLBACK}.` };
    }
  }
  // Only the chosen theme's styles apply.
  function useStyles(name) {
    document.querySelectorAll('link.theme-css').forEach((l) => { l.disabled = !l.classList.contains(`theme-${name}`); });
  }

  return { CONTRACT, FALLBACK, WORDS, LEGEND_IF, problem, fill, legendOf, load, useStyles };
}));
