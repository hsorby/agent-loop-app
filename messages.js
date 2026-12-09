// What became of each message sent to a session from a message box: a pure function of the ledger's file list and
// state/message_receipts.json. Loaded in the browser (window.LoopMessages) and by Node (tests/messages.test.js).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoopMessages = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // A message's file name is the app's stamp of when it was sent; its images are <stamp>-<n>.<ext>.
  const STAMP = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z-[a-z0-9]+\.json$/;
  const name = (path) => path.slice(path.lastIndexOf('/') + 1);

  // The newest `limit` messages sent to the session with this job id, newest first, as
  // {path, sent, state, at, why, reply}. paths: every file in the ledger. receipts: the `receipts` of
  // state/message_receipts.json, {path: {state: 'delivered', at, started, reply: {at, text, cut}} | {state: 'failed', why}}.
  // state is the receipt's, or without a receipt 'waiting' (the loop has not delivered it yet), or 'unknown' when the
  // message is older than every message the receipts name (the loop keeps only the latest receipts). A delivered
  // message is 'working' once the session's turn has taken it (`started`) and 'replied' once that turn has ended
  // (`reply`: the session's last text of the turn, cut by the loop when `cut`).
  function sent(paths, job, receipts, limit) {
    const dir = `messages/${job}/`;
    const oldest = Object.keys(receipts).map(name).sort()[0];
    return [...paths].filter((p) => p.startsWith(dir) && STAMP.test(p.slice(dir.length))).sort().reverse().slice(0, limit)
      .map((path) => {
        const m = STAMP.exec(name(path));
        const r = receipts[path];
        const got = r && r.state === 'delivered' ? (r.reply ? 'replied' : r.started ? 'working' : 'delivered') : r && r.state;
        const state = got || (oldest && name(path) < oldest ? 'unknown' : 'waiting');
        return { path, sent: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`, state, at: (r && r.at) || null, why: (r && r.why) || null,
          reply: (state === 'replied' && r.reply) || null };
      });
  }

  // The opening of a reply, for the list: its first lines whole, at most `lines` of them and `chars` characters (a
  // longer first line is cut at a word and ends in an ellipsis). It stops before a table or a code block it cannot
  // show whole. -> { head, more }: more says the reply goes on.
  function opening(text, lines = 3, chars = 240) {
    const all = String(text || '').trim();
    const rows = all.split('\n');
    const table = (line) => /^\s*\|/.test(line || '');
    let n = 0;
    for (let shown = 0, size = 0; n < rows.length; n += 1) {
      if (rows[n].trim()) {
        if (shown === lines || size + rows[n].length > chars) break;
        shown += 1;
      }
      size += rows[n].length + 1;
    }
    if (table(rows[n])) while (n && table(rows[n - 1])) n -= 1;
    const fences = rows.slice(0, n).flatMap((line, i) => (/^```/.test(line) ? [i] : []));
    if (n < rows.length && fences.length % 2) n = fences[fences.length - 1];
    let head = rows.slice(0, n).join('\n').trim();
    if (!head && all) {
      const cut = all.slice(0, chars);
      head = `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : chars)}…`;
    }
    return { head, more: head !== all };
  }

  // The one line a sent message is listed by: the first line of its text, or a note that it was only images.
  const gist = (doc) => (doc.text || '').trim().split('\n')[0] || ((doc.images || []).length ? '(images only)' : '');

  return { sent, gist, opening };
});
