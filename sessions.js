// The sessions as the app sees them: each one's role, priority and mood, the sessions with a special role (the
// maintainer, GOD, the triage owl), the sky the weekly usage makes, and the snapshot the Hive tab's theme draws
// (themes/README.md). Data only: no drawing. Loaded in the browser (window.LoopSessions) and by Node (tests).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoopSessions = api;
}(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  // ---------------------------------------------------------------- roles

  const PRIORITIES = ['high', 'med', 'low'];
  // Session priorities (state/priorities.json {name: {priority}}), set by the app when it loads the tree.
  let priorities = {};
  const setPriorities = (p) => { priorities = p || {}; };
  // The session names with a role, from the store's settings.json (LoopSettings.merge; these are its defaults).
  let names = { director: 'LOOP', implement_prefix: 'IMPLEMENT-', default_priority: 'med' };
  // The weekly usage % where summer, autumn and winter begin (settings.json seasons).
  let seasonBounds = [25, 50, 75];
  // What the app calls each role; setSettings names the director and implementers.
  const ROLE_TEXT = { high: 'high priority', med: 'med priority', low: 'low priority', implement: 'IMPLEMENT', loop: 'LOOP' };
  function setSettings(s) {
    names = { director: s.sessions.director, implement_prefix: s.sessions.implement_prefix, default_priority: s.default_priority };
    seasonBounds = [...s.seasons];
    ROLE_TEXT.loop = names.director;
    ROLE_TEXT.implement = names.implement_prefix.replace(/-$/, '');
  }
  const known = (p) => (PRIORITIES.includes(p) ? p : null);
  // A session's priority: the stored one, else its status row's, else its name's HIGH-/MED-/LOW- prefix, else the
  // default priority. A value that is not high, med or low is passed over.
  function priorityOf(agent) {
    const n = String(agent.name || '');
    const m = /^(HIGH|MED|LOW)-/i.exec(n);
    return known(priorities[n] && priorities[n].priority) || known(agent.priority) || (m ? m[1].toLowerCase() : known(names.default_priority) || 'med');
  }
  // The role: the director (LOOP), an implementer (the name's IMPLEMENT- prefix), else the priority.
  function roleOf(agent) {
    const n = String(agent.name || '');
    if (agent.loop || n === names.director) return 'loop';
    return n.toLowerCase().startsWith(names.implement_prefix.toLowerCase()) ? 'implement' : priorityOf(agent);
  }
  // The role colours, wherever the app shows a session (and handed to the theme). Order: LOOP, IMPLEMENT, high, med, low.
  const COLOURS = { high: '#e0482f', implement: '#3f8fe0', med: '#f0a92a', low: '#5fb04a', loop: '#f3d36b' };
  const ROLE_ORDER = ['loop', 'implement', 'high', 'med', 'low'];
  const roleRank = (agent) => ROLE_ORDER.indexOf(roleOf(agent));
  // blocked: waiting on the owner. working (and running). Anything else (stalled, stopped): quiet.
  const MOOD_ORDER = ['blocked', 'working', 'quiet'];
  function moodOf(agent) {
    if (agent.state === 'blocked') return 'blocked';
    if (agent.state === 'working' && agent.running !== false) return 'working';
    return 'quiet';
  }

  // GOD: the session that profiles the agent setup (the owner, 2026-11-27), named badger, GOD or god-....
  const isGod = (name) => /^(god|badger)\b/i.test(String(name || ''));
  // The issue triage session (the owner, 2026-12-01): its name starts issue-triage or has the word owl.
  const isOwl = (name) => /^issue-triage|(^|[-_ ])owl([-_ ]|$)/i.test(String(name || ''));

  // GOD's entries in index.json (items posted from GOD or from its session `name`): its latest profile (the newest
  // content entry titled "...profile...", else its newest content entry), its open questions, and its other open
  // content entries, newest first.
  function godEntries(items, name) {
    const from = (it) => { const n = (it.from && it.from.name) || it.from; return isGod(n) || (name && n === name); };
    const mine = (items || []).filter(from).sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
    const content = mine.filter((it) => it.kind === 'review' && it.category !== 'pr');
    const profile = content.find((it) => /profile/i.test(it.title || '')) || content[0] || null;
    return { profile,
      questions: mine.filter((it) => it.kind === 'question' && it.status === 'open'),
      open: content.filter((it) => it !== profile && it.status === 'open') };
  }

  // ---------------------------------------------------------------- the sky

  // Night from SUN_PCT of the weekly usage on, or while the usage guard holds.
  const SUN_PCT = 95;
  // The sky for a usage figure (state/usage.json: {pct, held, override, woken, stale}, or null when unknown):
  // {night, lamp, held, woken}. Night while held, and from SUN_PCT on (the guard overridden: `usage-guard off`). A lamp
  // at night when the guard is overridden or an Urgent message woke a session.
  function skyOf(usage) {
    const u = usage || {}, woken = u.woken || [];
    const night = !!u.held || (u.pct != null && u.pct >= SUN_PCT);
    return { night, lamp: night && (!!u.override || woken.length > 0), held: !!u.held, woken };
  }
  // The seasons of the weekly usage: spring up to the first bound, then summer, autumn and, from the last, winter.
  const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
  // The season for the weekly usage pct (bounds: settings.json seasons), or null when there is no figure.
  function seasonOf(pct, bounds = seasonBounds) {
    if (pct == null) return null;
    return SEASONS[bounds.filter((b) => pct >= b).length];
  }
  // The 5-hour window, in ms.
  const WINDOW_MS = 5 * 3600 * 1000;
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  // The offset (ms) of time zone `zone` from UTC at the instant ms; 0 for no zone, null for one Intl does not know.
  function zoneOffset(ms, zone) {
    if (!zone) return 0;
    try {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric',
        month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(ms).map((x) => [x.type, +x.value]));
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
    } catch (e) {
      return null;
    }
  }
  // When a /usage limit resets (ms), from its `resets` text: "Dec 10 at 7:50pm (Pacific/Auckland)", "Nov 23, 1:19pm
  // (Pacific/Auckland)" or "7:50pm (Pacific/Auckland)" (a time alone: its next occurrence after nowMs), in the zone named
  // (UTC without one); the date's year is the one that puts it nearest nowMs. null when it cannot be read.
  function resetAt(text, nowMs) {
    const m = /^(?:([a-z]{3})[a-z]*\s+(\d{1,2})(?:,|\s+at)?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:\(([^)]+)\))?/i.exec(String(text || '').trim());
    if (!m) return null;
    const hour = (+m[3] % 12) + (m[5].toLowerCase() === 'pm' ? 12 : 0), min = +(m[4] || 0), zone = m[6] || null;
    const at = (y, mo, d) => {
      const wall = Date.UTC(y, mo, d, hour, min);
      const o1 = zoneOffset(wall, zone);
      if (o1 == null) return null;
      return wall - zoneOffset(wall - o1, zone);
    };
    const now = new Date(nowMs + (zoneOffset(nowMs, zone) || 0));
    if (m[1]) {
      const mo = MONTHS.indexOf(m[1].toLowerCase());
      if (mo < 0) return null;
      const cands = [-1, 0, 1].map((dy) => at(now.getUTCFullYear() + dy, mo, +m[2])).filter((x) => x != null);
      return cands.length ? cands.reduce((a, b) => (Math.abs(b - nowMs) < Math.abs(a - nowMs) ? b : a)) : null;
    }
    let t = at(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    if (t == null) return null;
    while (t <= nowMs) t += 24 * 3600 * 1000;
    return t;
  }
  // How far the 5-hour usage runs ahead of the window's time (percentage points): its pct less the share of the 5 hours
  // gone by nowMs (100 * (1 - time to its reset / 5 h)). Negative when it is behind; null without a reset time.
  function sessionAhead(limit, nowMs) {
    if (!limit || limit.pct == null) return null;
    const r = resetAt(limit.resets, nowMs);
    if (r == null) return null;
    const gone = Math.max(0, Math.min(1, 1 - (r - nowMs) / WINDOW_MS));
    return limit.pct - 100 * gone;
  }
  // A weekly figure is stale (drawn faded, "unknown") once over USAGE_STALE_S old.
  const USAGE_STALE_S = 2 * 3600;
  // The weekly usage for the sky: the usage guard's figure (state/usage.json: {pct, resets, at (s), held, override,
  // woken}) when there is one, else the weekly limit of `loop status`'s /usage reading (status.json usage: {at (ISO),
  // limits [{name, pct, resets}], stale}): "Week (all models)", or the first "Week" limit, never held, `source: 'status'`.
  // {..., stale} or null when neither has a figure. nowS: the time in seconds.
  function weeklyUsage(guard, status, nowS) {
    if (guard && guard.pct != null) return { ...guard, stale: nowS - guard.at > USAGE_STALE_S };
    const limits = (status && status.limits) || [];
    const week = limits.find((l) => /week.*all/i.test(l.name || '')) || limits.find((l) => /week/i.test(l.name || ''));
    if (!week || week.pct == null) return null;
    const at = Math.round(Date.parse(status.at) / 1000);
    return { pct: Number(week.pct), resets: week.resets || '', at, held: false, override: false, source: 'status',
      stale: !!status.stale || !(nowS - at <= USAGE_STALE_S) };
  }

  // ---------------------------------------------------------------- messages

  // The messages between a and b (state/messages.json): {a, b, count (the pair's), ab and ba (how many each way),
  // msgs (newest first)}.
  function pathMessages(messages, a, b) {
    const pr = ((messages || {}).pairs || []).find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a)) || { count: 0 };
    const between = ((messages || {}).messages || []).filter((m) => (m.from === a && m.to === b) || (m.from === b && m.to === a));
    return { a, b, count: pr.count, ab: between.filter((m) => m.from === a).length, ba: between.filter((m) => m.from === b).length,
      msgs: [...between].sort((x, y) => String(y.at).localeCompare(String(x.at))) };
  }

  // ---------------------------------------------------------------- the snapshot

  // What the Hive tab's theme draws (themes/README.md has its full shape), from
  //   agents: status.json agents[]; messages: state/messages.json; food: status.json usage.food ({total, per_session});
  //   maintainer: status.json usage.maintainer; usage: state/usage.json with `stale` added; session: the 5-hour limit
  //   ({pct, ahead}: ahead from sessionAhead); tree: growth.derive(); branchNames: whether to name the branches.
  // The maintainer, GOD and the triage owl are no session of the snapshot, and their messages are left out; a session
  // named in messages.json but missing from the status is a quiet session marked ghost. Sessions come in the app's
  // order: by role (LOOP, IMPLEMENT, high, med, low), then blocked, working, quiet, then by name.
  function snapshot({ agents, messages, food, maintainer, usage, session, tree, branchNames } = {}) {
    const mt = maintainer && maintainer.name ? maintainer : null;
    const rows = (agents || []).filter((a) => a && a.name);
    const god = rows.find((a) => isGod(a.name)) || null;
    const owl = rows.find((a) => isOwl(a.name)) || null;
    const apart = (n) => (mt && n === mt.name) || isGod(n) || isOwl(n);
    const all = rows.filter((a) => !apart(a.name));
    const seen = new Set(all.map((a) => a.name));
    const pairs = ((messages || {}).pairs || []).filter((pr) => !apart(pr.a) && !apart(pr.b));
    for (const pr of pairs) {
      for (const n of [pr.a, pr.b]) {
        if (n && !seen.has(n)) { seen.add(n); all.push({ name: n, state: 'stalled', running: false, ghost: true }); }
      }
    }
    const sky = skyOf(usage);
    const woken = new Set(sky.woken);
    const sessions = all.map((a) => {
      const mood = moodOf(a), t = Number((a.week_tokens || {}).total);
      return { name: a.name, role: roleOf(a), mood, tokens: Number.isFinite(t) ? t : null,
        idle: (a.idle_with_work || []).length > 0, ghost: !!a.ghost,
        asleep: sky.held ? !(mood === 'working' && woken.has(a.name)) : null };
    }).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role)
      || MOOD_ORDER.indexOf(a.mood) - MOOD_ORDER.indexOf(b.mood) || a.name.localeCompare(b.name));
    const by = new Map(sessions.map((s) => [s.name, s]));
    const queued = Object.entries((food || {}).per_session || {}).sort(([a], [b]) => a.localeCompare(b))
      .map(([name, k]) => ({ for: name, role: by.has(name) ? by.get(name).role : roleOf({ name }), count: Math.max(0, Math.round(k) || 0) }));
    const u = usage && usage.pct != null ? usage : null;
    return {
      sessions, colours: { ...COLOURS },
      maintainer: mt ? { name: mt.name, at: mt.at || null } : null,
      profiler: god ? { name: god.name } : null,
      triage: owl ? { name: owl.name } : null,
      messages: pairs.filter((pr) => pr.a !== pr.b && pr.count > 0).map((pr) => ({ a: pr.a, b: pr.b, count: pr.count })),
      tasks: { total: Math.max(0, Math.round((food || {}).total || 0)), queued },
      sky: { night: sky.night, lamp: sky.lamp, held: sky.held, sunset: SUN_PCT,
        season: u ? seasonOf(u.pct) : null, seasons: [...seasonBounds],
        weekly: u ? { pct: u.pct, stale: !!u.stale } : null,
        session: session && session.pct != null ? { pct: session.pct, ahead: session.ahead != null ? session.ahead : null } : null },
      tree: tree || null, branchNames: !!branchNames,
    };
  }

  // ---------------------------------------------------------------- the Claude login

  // status.json `login` ({expired, since, sessions, expires_at}): the sessions stopped because the Claude login expired,
  // and when the current login runs out. A status without the block (an older ledger) is not expired.
  const isoOrNull = (x) => (typeof x === 'string' && x && Number.isFinite(Date.parse(x)) ? x : null);
  function loginOf(status) {
    const l = (status && status.login) || {};
    const sessions = Array.isArray(l.sessions) ? l.sessions.filter((n) => typeof n === 'string' && n) : [];
    return { expired: l.expired === true, since: isoOrNull(l.since), sessions, expiresAt: isoOrNull(l.expires_at) };
  }
  // Renew before it stops sessions: the quieter warning while the login has not expired and runs out within
  // LOGIN_WARN_DAYS. Its headline (the banner puts /login after it), or null.
  const LOGIN_WARN_DAYS = 3;
  function loginSoon(login, now = Date.now()) {
    if (login.expired || !login.expiresAt) return null;
    const days = (Date.parse(login.expiresAt) - now) / 864e5;
    if (days > LOGIN_WARN_DAYS) return null;
    const n = Math.ceil(days);
    const when = days <= 0 ? 'has run out' : n <= 1 && days < 1 ? 'expires within a day' : `expires in ${n} days`;
    return `The Claude login ${when}.`;
  }
  // A status row stopped by the expired login (state "stalled", why "login expired").
  const LOGIN_WHY = 'login expired';
  const loginStopped = (row) => String((row && row.why) || '').trim().toLowerCase() === LOGIN_WHY;
  // The banner's and the notification's headline, or null when the login has not expired. What to do (LOGIN_FIX) goes
  // after it, with /login on a line of its own in the banner.
  function loginHeadline(login) {
    if (!login.expired) return null;
    const n = login.sessions.length;
    return `${n ? `${n} session${n === 1 ? '' : 's'}` : 'Sessions'} stopped: the Claude login expired.`;
  }
  const LOGIN_FIX = 'Run /login in any session.';
  // One notification per expiry: its key is when it began (login.since). `last` is the key already notified.
  const loginKey = (login) => (login.expired ? login.since || 'expired' : null);
  const loginNotify = (login, last) => { const k = loginKey(login); return k != null && k !== last; };

  return { PRIORITIES, setPriorities, setSettings, priorityOf, roleOf, roleRank, moodOf, COLOURS, ROLE_ORDER, ROLE_TEXT,
    MOOD_ORDER, isGod, isOwl, godEntries, SUN_PCT, skyOf, SEASONS, seasonOf, USAGE_STALE_S, weeklyUsage, WINDOW_MS, resetAt, sessionAhead, pathMessages, snapshot,
    loginOf, LOGIN_WHY, LOGIN_FIX, LOGIN_WARN_DAYS, loginSoon, loginStopped, loginHeadline, loginKey, loginNotify };
}));
