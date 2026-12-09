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
  // {path, sent, state, at, why}. paths: every file in the ledger. receipts: the `receipts` of
  // state/message_receipts.json, {path: {state: 'delivered', at} | {state: 'failed', why}}.
  // state is the receipt's, or without a receipt 'waiting' (the loop has not delivered it yet), or 'unknown' when the
  // message is older than every message the receipts name (the loop keeps only the latest receipts).
  function sent(paths, job, receipts, limit) {
    const dir = `messages/${job}/`;
    const oldest = Object.keys(receipts).map(name).sort()[0];
    return [...paths].filter((p) => p.startsWith(dir) && STAMP.test(p.slice(dir.length))).sort().reverse().slice(0, limit)
      .map((path) => {
        const m = STAMP.exec(name(path));
        const r = receipts[path];
        const state = r ? r.state : oldest && name(path) < oldest ? 'unknown' : 'waiting';
        return { path, sent: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`, state, at: (r && r.at) || null, why: (r && r.why) || null };
      });
  }

  // The one line a sent message is listed by: the first line of its text, or a note that it was only images.
  const gist = (doc) => (doc.text || '').trim().split('\n')[0] || ((doc.images || []).length ? '(images only)' : '');

  return { sent, gist };
});
