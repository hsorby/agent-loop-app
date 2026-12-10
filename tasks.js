// The Tasks tab's logic: what a waiting task waits on, and the live state each agent's tasks are shown under.
// Pure functions of state/tasks.json, index.json and state/status.json. Loaded in the browser (window.LoopTasks)
// and by Node (tests/tasks.test.js).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoopTasks = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const ITEM = /^[QRC]-\d+$/;
  const TASK = /^T-\d+$/;
  const PR = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/i;
  const OPEN = ['question', 'content', 'pr'];
  // todo reads as "queued": a queue behind a working agent is not a stall.
  const STATUS_LABEL = { todo: 'queued', doing: 'doing', waiting: 'waiting', done: 'done' };
  const GROUPS = [['working', 'Working now'], ['blocked', 'Blocked'], ['idle', 'Idle'], ['untracked', 'Not tracked']];

  const prKey = (url) => { const m = PR.exec(url || ''); return m ? `${m[1]}/${m[2]}#${m[3]}`.toLowerCase() : null; };

  // What waiting task `t` waits on -> {kind: item | pr | task | text | none, on, owner, review?, session?, merge?, repo?, n?}.
  // Only an open, unanswered loop item is the owner's to act on (owner: true). A PR names the open review item that
  // covers it, if any (an approved PR has a merge task, which waits name instead); a task names the session it is for, and a
  // merge task (one with a `pr`) the PR it merges. items: index.json items; tasks: all tasks.
  function waitOf(t, items, tasks) {
    const on = t.waiting_on || '';
    if (!on) return { kind: 'none', on, owner: false };
    if (ITEM.test(on)) {
      const it = items.find((x) => x.id === on);
      return { kind: 'item', on, owner: !!it && OPEN.includes(it.section), answered: !!it && !OPEN.includes(it.section) };
    }
    const pr = PR.exec(on);
    if (pr) {
      const key = prKey(on);
      const review = items.find((x) => x.kind === 'review' && OPEN.includes(x.section) && (x.links || []).some((l) => prKey(l) === key));
      return { kind: 'pr', on, owner: false, repo: pr[2], n: pr[3], review: review ? review.id : null };
    }
    if (TASK.test(on)) {
      const other = tasks.find((x) => x.id === on);
      const m = other && PR.exec(other.pr || '');
      return { kind: 'task', on, owner: false, session: other ? other.for : null, merge: m ? `${m[2]} #${m[3]}` : null };
    }
    return { kind: 'text', on, owner: false };
  }

  // The live state an agent's tasks are shown under -> {key: working | blocked | idle | untracked, label, interactive}.
  // rows: status.json agents. A session with no row is one the loop cannot see: not tracked, not idle. interactive: its
  // row's kind is "interactive" (a VS Code or terminal session).
  function agentState(name, rows) {
    const r = (rows || []).find((x) => x.name === name);
    if (!r) return { key: 'untracked', label: 'not tracked', interactive: false };
    const interactive = r.kind === 'interactive';
    if (r.state === 'working') return { key: 'working', label: 'working now', interactive };
    if (r.state === 'blocked') return { key: 'blocked', label: r.items && r.items.length ? `blocked on ${r.items.join(', ')}` : `blocked: ${r.why || 'waiting'}`, interactive };
    return { key: 'idle', label: `idle${r.why ? `: ${r.why.replace(/^idle: /, '')}` : ''}`, interactive };
  }

  // A task left doing while its agent is idle (not working, not blocked): the Tasks tab flags it. state: agentState's.
  const idleDoing = (t, state) => t.status === 'doing' && state.key === 'idle';

  return { STATUS_LABEL, GROUPS, waitOf, agentState, idleDoing, prKey };
});
