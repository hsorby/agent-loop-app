"""Headless check of the loop app against a fake GitHub API backed by a fixture loop repo.

    python tests/app_check.py --loop <data repo>/bin/loop [--graph provenance_graph.json] [--shots DIR]

The fixture repo is made with `loop post` (LOOP_NO_GIT=1); api.github.com is served from it by
Playwright route interception, so answers, detail requests and images are really written. Checks, at
phone and computer width: the board, a question with figure, maths, table and file excerpt; option +
answer; a detail request with an image (Enter sends); the added detail (figure + text) shown in place;
a review with provenance, quiz (marking, reason, score, start again) and checklist; no console errors
and no sideways scrolling.
"""
import datetime as dt
import argparse
import base64
import hashlib
import http.server
import json
import re
import os
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import unquote, urlparse

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAIAAAAt/+nTAAAAJklEQVR4nO3BAQ0AAADCoPdPbQ8HFAAAAAAAAAAAAAAAAAAAAPwZQCAAAQ7Nm1cAAAAASUVORK5CYII=')
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')


USAGE = """Current session: 43% used · resets Nov 23, 1:19pm (Pacific/Auckland)
Current week (all models): 57% used · resets Nov 26, 7am (Pacific/Auckland)
Current week (Fable): 92% used · resets Nov 26, 7am (Pacific/Auckland)

Last 24h · 663 requests · 17 sessions
  77%  Start fresh when you switch tasks · run /clear
"""


def loop(loop_bin, repo, *args, **extra):
    env = dict(os.environ, LOOP_REPO=str(repo), LOOP_NO_GIT='1', LOOP_JOBS_DIR=str(repo / 'nojobs'),
               LOOP_QUEUE=str(repo / 'noqueue.json'), LOOP_PROJECTS_DIR=str(repo / 'noprojects'),
               LOOP_FAKE_USAGE=USAGE, **extra)
    r = subprocess.run([sys.executable, str(loop_bin), *args], env=env, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


def make_fixture(loop_bin, tmp, graph):
    repo = tmp / 'repo'
    repo.mkdir()
    (tmp / 'fig.png').write_bytes(PNG)
    q = {'title': 'Which step size for the run?', 'blocks': [
        {'type': 'text', 'md': 'The run uses $\\lambda \\in [10^{-3}, 10^{1}]$.\n\n$$\nE = \\frac{\\|x - \\hat x\\|}{\\|x\\|}\n$$\n\n'
                               '| step | error |\n|---|---|\n| 1e1 | 0.65 |\n| 1e3 | 0.71 |\n\n- **small** step\n- *large* step'},
        {'type': 'figure', 'src': 'fig.png', 'caption': 'Error by step size'},
        {'type': 'file', 'ref': 'src/solver/step.py:120', 'code': 'def fit(x):\n    return solve(x)\n', 'highlight': [121]}]}
    (tmp / 'q.json').write_text(json.dumps(q))
    loop(loop_bin, repo, 'post', 'question', '--from', 'HIGH-session-a', '--blocking',
         '--holds-up', 'the run', 'Which step size for the run?', '--option', 'Small step', '--option', 'Large step', '--spec', str(tmp / 'q.json'))
    show = [{'type': 'file', 'ref': 'a.py:3', 'code': 'x = 1\n'}]
    quiz = {'type': 'quiz', 'questions': [
        {'q': f'Question {k}?', 'show': show, 'options': [f'opt {c}{k}' for c in 'abcd'], 'correct': k,
         'why': f'reason {k}', 'ref': f'a.py:{k + 3}'} for k in range(4)]}
    blocks = []
    if graph:
        (tmp / 'graph.json').write_text(Path(graph).read_text())
        blocks.append({'type': 'provenance', 'graph': 'graph.json'})
    else:
        blocks.append({'type': 'provenance', 'output_dir': 'out/run1', 'commit': 'abc123', 'steps': [
            {'name': 'Model source', 'mark': 'inherited', 'does': 'BG model'},
            {'name': 'Fit k', 'mark': 'calibrated', 'does': 'fits k to obs A'},
            {'name': 'Set g', 'mark': 'set_by_hand', 'detail': 'g = 2, because the data lack it'}]})
    blocks += [{'type': 'text', 'md': 'What the PR does.'},
               {'type': 'steps', 'kind': 'check', 'title': 'How to check it', 'steps': [
                   {'do': 'Open the PR build and load the demo folder.', 'see': 'The Progress tab shows the cost falling.'}]},
               {'type': 'diagram', 'title': 'What changed', 'nodes': [
                   {'id': 'a', 'title': 'workflow.json', 'mark': 'changed', 'lines': ['steps own their ids']},
                   {'id': 'b', 'title': 'run()', 'mark': 'added'},
                   {'id': 'c', 'title': 'old loader', 'mark': 'removed'}],
                'edges': [{'from': 'a', 'to': 'b', 'label': 'read by'}, {'from': 'a', 'to': 'c'}]},
               quiz,
               {'type': 'checklist', 'items': ['merge #1 first', 'CI green']}]
    (tmp / 'r.json').write_text(json.dumps({'title': 'PR 12 review guide', 'page': 'result', 'blocks': blocks}))
    loop(loop_bin, repo, 'post', 'review', '--from', 'HIGH-session-b', '--importance', 'med', '--spec', str(tmp / 'r.json'),
         '--link', 'https://github.com/org/repo/pull/12', '--category', 'pr')    # a result page filed as a PR review
    loop(loop_bin, repo, 'post', 'question', 'A low one', '--from', 'LOW-x')
    loop(loop_bin, repo, 'post', 'review', 'Run under way', '--from', 'LOW-x', '--importance', 'low',
         '--stage', 'in-progress', '--link', 'https://example.org/run')
    batch = {'title': 'Two set-up choices', 'questions': [
        {'text': 'Which mesh?', 'options': ['coarse', {'label': 'fine', 'detail': 'slower'}]},
        {'text': 'Which solver?', 'options': ['implicit', 'explicit'],
         'blocks': [{'type': 'figure', 'src': 'fig.png', 'caption': 'cost'}]}]}
    (tmp / 'batch.json').write_text(json.dumps(batch))
    loop(loop_bin, repo, 'post', 'question', '--from', 'MED-y', '--spec', str(tmp / 'batch.json'))
    (repo / 'nojobs/aaaa0001').mkdir(parents=True)
    (repo / 'nojobs/aaaa0001/state.json').write_text(json.dumps({
        'name': 'HIGH-session-a', 'state': 'blocked', 'tempo': 'blocked', 'updatedAt': '2026-11-23T00:00:00Z',
        'detail': 'waiting on LOOP Q-0001 after drafting the run plan'}))
    loop(loop_bin, repo, 'status', '--force')
    (repo / 'state/people.json').write_text(json.dumps({'students': ['Ana', 'Ben', 'Cal']}))
    (repo / 'state/zotero_collections.json').write_text(json.dumps({'collections': [
        {'key': 'AAAA1111', 'id': 1, 'name': 'ROM'}, {'key': 'BBBB2222', 'id': 2, 'name': 'ROM / OpInf'}]}))
    return repo


def serve(directory):
    handler = lambda *a: http.server.SimpleHTTPRequestHandler(*a, directory=str(directory))
    srv = socketserver.TCPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def blob_sha(data):
    return hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()


def fake_github(repo):
    def handle(route):
        req = route.request
        u = urlparse(req.url)
        parts = [unquote(p) for p in u.path.split('/')]
        if req.headers.get('authorization') != 'Bearer test-token':
            return route.fulfill(status=401, body='{}')
        if '/git/trees/' in u.path:
            files = sorted(p for p in repo.rglob('*') if p.is_file() and '.loop' not in p.parts)
            blobs = [{'path': str(p.relative_to(repo)), 'type': 'blob', 'sha': blob_sha(p.read_bytes())} for p in files]
            root = hashlib.sha1(json.dumps(blobs).encode()).hexdigest()
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'sha': root, 'tree': blobs}))
        if parts[4] == 'contents' if len(parts) > 4 else False:
            rel = '/'.join(parts[5:])
            f = repo / rel
            if req.method == 'PUT':
                body = json.loads(req.post_data)
                f.parent.mkdir(parents=True, exist_ok=True)
                f.write_bytes(base64.b64decode(body['content']))
                return route.fulfill(status=201, content_type='application/json',
                                     body=json.dumps({'content': {'path': rel, 'sha': blob_sha(f.read_bytes())}}))
            if not f.is_file():
                return route.fulfill(status=404, body='{}')
            return route.fulfill(status=200, body=f.read_bytes(),
                                 content_type='image/png' if f.suffix == '.png' else 'application/json')
        return route.fulfill(status=404, body='{}')
    return handle


def check(page, cond, what, failures):
    ok = bool(cond)
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok:
        failures.append(what)


def wait_js(page, expr, timeout=30.0):
    """Wait until the JavaScript expression `expr` is true on the page.

    Use this, never page.wait_for_function: that polls with eval, which the app's Content-Security-Policy refuses, so
    it fails whenever the condition is not already true when it is called."""
    end = time.monotonic() + timeout
    while not page.evaluate(expr):
        if time.monotonic() > end:
            raise TimeoutError(f'still false after {timeout:g} s: {expr}')
        page.wait_for_timeout(50)

# An interactive block's file: reports what it could do. The network call is spelt so loop check-spec's static scan
# misses it: the frame's own policy must block it at run time.
INTERACTIVE_HTML = """<!doctype html><html><body><p id="out">waiting</p><div style="height: 1000px"></div><script>
const r = ['ran'];
try { parent.document.title; r.push('parent open'); } catch (e) { r.push('parent blocked'); }
try { localStorage.length; r.push('storage open'); } catch (e) { r.push('storage blocked'); }
window['fe' + 'tch']('frame.html').then(() => 'network open', () => 'network blocked').then((f) => {
  r.push(f); const o = document.getElementById('out'); o.textContent = r.join('; '); o.dataset.done = '1'; });
</script></body></html>"""

PDF = b'%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'

# Records window.open and navigator.share instead of opening anything; `act` sets navigator.userActivation.isActive.
FILE_STUBS = """
window.__opens = []; window.__shared = []; window.__act = true;
window.open = (u) => { const r = { u, href: null }; window.__opens.push(r);
  return { close() { r.closed = true; }, location: { set href(v) { r.href = v; } } }; };
navigator.canShare = () => true;
navigator.share = async (d) => { window.__shared.push(d.files.map((f) => ({ name: f.name, type: f.type, size: f.size }))); };
Object.defineProperty(navigator, 'userActivation', { get: () => ({ isActive: window.__act }) });
"""
STANDALONE = """
const mm = window.matchMedia.bind(window);
window.matchMedia = (q) => q.includes('display-mode: standalone') ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q);
"""


def check_file_links(browser, base, repo, vp, label, failures):
    """A Read entry's PDF opens from the tap that asked for it, typed application/pdf, while the download is slow:
    a browser tab opens a blank tab at once and points it at the file; the installed app shares the file."""
    (repo / 'personal' / 'read-pdf').mkdir(parents=True, exist_ok=True)
    (repo / 'personal' / 'read-pdf' / 'paper.pdf').write_bytes(PDF)
    (repo / 'personal' / 'read-pdf' / 'entry.json').write_text(json.dumps({
        'id': 'read-pdf', 'kind': 'read', 'title': 'PDF paper', 'priority': 'low', 'deadline': None, 'done': False,
        'created': '2026-01-01T00:00:00Z', 'files': ['paper.pdf']}))
    gh = fake_github(repo)

    # A slow PDF download. While `hold` is set, PDF requests wait in `held` until the test fulfils them, so a check that the
    # tap opened the tab before the download ended can't race it (a sleep here runs on the test's thread, inside click()).
    held, hold = [], [False]

    def slow(route):
        if urlparse(route.request.url).path.endswith('.pdf'):
            if hold[0]:
                held.append(route)
                return None
            time.sleep(0.8)
        return gh(route)

    def poll(page, js, timeout=5):
        end = time.time() + timeout
        while time.time() < end:
            v = page.evaluate(js)
            if v:
                return v
            time.sleep(0.05)
        return page.evaluate(js)

    for mode in ('tab', 'app'):
        ctx = browser.new_context(viewport=vp)
        ctx.add_init_script("localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop');")
        ctx.add_init_script(FILE_STUBS + (STANDALONE if mode == 'app' else ''))
        ctx.route('https://api.github.com/**', slow)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(base + '#/manual/read')
        link = page.locator('.mrow', has_text='PDF paper').locator('a.flink')
        link.wait_for()
        if mode == 'tab':
            hold[0] = True
            link.click()
            first = page.evaluate('window.__opens.slice()')
            check(page, len(first) == 1 and first[0]['u'] == '' and first[0]['href'] is None,
                  f'{label} PDF link: a tab opens in the tap, before the slow download ends {first}', failures)
            hold[0] = False
            while held:
                gh(held.pop())
            href = poll(page, 'window.__opens[0] && window.__opens[0].href')
            typ = page.evaluate('(u) => fetch(u).then((r) => r.blob()).then((b) => [b.type, b.size])', href) if href else None
            check(page, href and href.startswith('blob:') and typ == ['application/pdf', len(PDF)],
                  f'{label} PDF link: the tab goes to the file, typed application/pdf {href} {typ}', failures)
            link.click()
            again = page.evaluate('window.__opens.slice()')
            check(page, len(again) == 2 and again[1]['u'] == href, f'{label} PDF link: a loaded file opens straight away {again}', failures)
        else:
            link.click()
            shared = poll(page, 'window.__shared.length && window.__shared')
            check(page, page.evaluate('window.__opens.length') == 0 and shared == [[{'name': 'paper.pdf', 'type': 'application/pdf', 'size': len(PDF)}]],
                  f'{label} PDF link (installed app): shares the file, no blob: window {shared}', failures)
            # The tap's activation ran out while the file loaded: the link asks for a second tap, which shares.
            page.reload()
            link.wait_for()
            page.evaluate('window.__act = false')
            link.click()
            poll(page, "document.querySelector('a.flink.ready')")
            check(page, link.inner_text() == 'paper.pdf: tap again to open' and page.evaluate('window.__shared.length') == 0,
                  f'{label} PDF link (installed app): "tap again" once the tap has expired {link.inner_text()!r}', failures)
            page.evaluate('window.__act = true')
            link.click()
            check(page, page.evaluate('window.__shared.length') == 1 and link.inner_text() == 'paper.pdf',
                  f'{label} PDF link (installed app): the second tap shares it', failures)
        check(page, not errors, f'{label} PDF link ({mode}): no page errors {errors}', failures)
        ctx.close()


RELAY = 'https://relay.test.workers.dev'


def check_collab(page, ctx, base, loop_bin, repo, tmp, label, shots, failures):
    """A collab entry: the Content tab's Collab filter; its choices (take-down under More); Update content publishes it
    (`loop collab-sync`); the link opens the shared page (collab.html), which decrypts it and sends entries back through
    the relay; the feedback shows on the entry; Accept and close leaves the shared page read-only."""
    remote = tmp / 'remote'
    env = {'LOOP_COLLAB_REMOTE': str(remote), 'LOOP_COLLAB_RELAY': RELAY}
    spec = {'title': 'Lecture 3 notes', 'page': 'content', 'blocks': [
        {'type': 'text', 'md': 'Read before Friday: $E = mc^2$.'},
        {'type': 'section', 'title': 'Part 1', 'blocks': [{'type': 'figure', 'src': 'fig.png', 'caption': 'Error'}]},
        {'type': 'section', 'title': 'Part 2', 'blocks': [{'type': 'text', 'md': 'More.'}]}]}
    (tmp / 'collab.json').write_text(json.dumps(spec))
    cid = loop(loop_bin, repo, 'post', 'review', '--from', 'HIGH-a', '--importance', 'med', '--collab',
               '--spec', str(tmp / 'collab.json'), '--figure', str(tmp / 'fig.png'))
    item = lambda: json.loads((repo / 'items' / cid / 'item.json').read_text())
    page.goto(base + '#/list/review')
    page.reload()
    page.locator('.switch button', has_text='Collab').click()
    page.wait_for_selector('.switch button.on >> text=Collab')
    ids = page.locator('.cards .card .id').all_inner_texts()
    check(page, ids == [cid], f'Review: the Collab filter shows only collab entries {ids}', failures)

    page.goto(base + f'#/item/{cid}')
    page.wait_for_selector('.collab-box')
    choices = page.locator('.answer .choice-btn').evaluate_all('(bs) => bs.filter((b) => !b.closest(".collab-more")).map((b) => b.dataset.choice)')
    more = page.locator('.collab-more .choice-btn').evaluate_all('(bs) => bs.map((b) => b.dataset.choice)')
    check(page, choices == ['Update content', 'Send follow-up', 'Accept and close'] and more == ['Accept and take down']
          and not page.locator('.collab-more').evaluate('(d) => d.open'),
          f'Collab entry: Update content, Send follow-up, Accept and close; take-down under More {choices} {more}', failures)
    check(page, 'Not shared yet' in page.locator('.collab-state').inner_text() and page.locator('.collab-copy').count() == 0,
          'Collab entry: not shared yet, no link to copy', failures)
    page.locator('.choice-btn[data-choice="Update content"]').click()
    page.locator('.answer button.primary').click()
    page.wait_for_selector('.given')
    ans = [json.loads(f.read_text()) for f in sorted((repo / 'answers' / cid).glob('*.json'))]
    check(page, ans and ans[-1].get('choice') == 'Update content', 'Collab entry: Update content is sent as the choice', failures)
    loop(loop_bin, repo, 'pull')
    out = loop(loop_bin, repo, 'collab-sync', **env)
    c = item()['collab']
    link = f"https://hsorby.github.io/agent-loop-app/collab.html#{c.get('page')}.{c.get('key')}"   # no settings.json: the default
    page.reload()
    page.wait_for_selector('.collab-copy')
    check(page, 'published' in out and page.locator('.collab-link code').inner_text() == link
          and 'Shared, version 1' in page.locator('.collab-state').inner_text(),
          f'Collab entry: published, its link shown with Copy link {out!r}', failures)
    # A settings.json with only app_url: the link moves to that site; every other setting keeps its default.
    (repo / 'settings.json').write_text(json.dumps({'app_url': 'https://example.org/my-loop'}))
    page.reload()
    page.wait_for_selector('.collab-copy')
    moved = page.locator('.collab-link code').inner_text()
    check(page, moved == f"https://example.org/my-loop/collab.html#{c.get('page')}.{c.get('key')}",
          f'Collab entry: the link follows settings.json app_url {moved!r}', failures)
    (repo / 'settings.json').unlink()
    page.reload()
    page.wait_for_selector('.collab-copy')

    # The shared page, served from the published files; the relay writes to the inbox as the Worker does.
    pub = remote / 'agent-loop-app'
    sent = []

    def pages(route):
        rel = urlparse(route.request.url).path.lstrip('/')
        f = pub / rel
        return route.fulfill(status=200, body=f.read_bytes()) if f.is_file() else route.fulfill(status=404, body='')

    def relay(route):
        cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type'}
        if route.request.method == 'OPTIONS':
            return route.fulfill(status=204, headers=cors)
        body = json.loads(route.request.post_data)
        sent.append(body)
        f = remote / 'loop-collab-inbox' / 'feedback' / body['page'] / f'{len(sent)}.json'
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(body))
        return route.fulfill(status=200, content_type='application/json', headers=cors, body='{"ok": true}')
    v = ctx.new_page()
    verr = []
    v.on('console', lambda m: verr.append(m.text) if m.type == 'error' else None)
    v.on('pageerror', lambda e: verr.append(str(e)))
    v.route('**/collab/*/*', pages)
    v.route(RELAY + '/**', relay)
    viewer = base.replace('index.html', 'collab.html') + link.split('collab.html', 1)[1]
    v.goto(viewer)
    v.wait_for_selector('.collab-send')
    check(v, v.locator('h2').inner_text() == 'Lecture 3 notes' and v.locator('.katex').count() > 0
          and v.locator('img').first.get_attribute('src').startswith('blob:'),
          'Shared page: decrypted in the browser, with maths and its figure', failures)
    boxes = v.locator('textarea.collab-entry').evaluate_all('(ts) => ts.map((t) => t.dataset.section)')
    check(v, boxes == ['Part 1', 'Part 2', ''], f'Shared page: an entry box per section and one for anything else {boxes}', failures)
    v.locator('.collab-send').click()
    check(v, 'Nothing to send' in v.locator('.collab-send-box .status').inner_text() and not sent,
          'Shared page: an empty Send back sends nothing', failures)
    v.locator('details.section', has_text='Part 1').locator('summary').click()
    v.locator('textarea[data-section="Part 1"]').fill('Typo in the caption.')
    v.locator('.collab-name').fill('Sam')
    check(v, v.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Shared page: no sideways scroll', failures)
    if shots:
        v.screenshot(path=f'{shots}/{label}-collab-page.png', full_page=True)
    v.locator('.collab-send').click()
    v.wait_for_selector('.collab-send-box .status >> text=Sent back')
    check(v, sent == [{'page': c['page'], 'name': 'Sam', 'entries': [{'section': 'Part 1', 'text': 'Typo in the caption.'}]}]
          and v.locator('textarea[data-section="Part 1"]').input_value() == '',
          f'Shared page: Send back posts the entries to the relay {sent}', failures)
    loop(loop_bin, repo, 'collab-sync', **env)
    page.reload()
    page.wait_for_selector('.collab-fb')
    fb = page.locator('.collab-box').inner_text()
    check(page, 'Sent back (1)' in fb and 'Sam' in fb and 'Typo in the caption.' in fb,
          'Collab entry: what recipients sent back is shown on it', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-collab-entry.png', full_page=True)

    v.goto(viewer.rsplit('.', 1)[0] + '.' + 'A' * 43)
    v.reload()                                         # only the #fragment changed
    v.wait_for_selector('.empty >> text=does not open')
    check(v, v.locator('.collab-send').count() == 0, 'Shared page: a wrong key opens nothing', failures)

    # T-0461: named people. Add Alex and Sam in the app: each gets their own link; Alex's page greets him, sends his
    # link's token, and what he sends is kept under his name, apart from the open link's.
    page.locator('.collab-add-names').fill('Alex, Sam')
    page.locator('.collab-add').click()
    page.wait_for_selector('.given >> text=Add people: Alex, Sam')
    ans = [json.loads(f.read_text()) for f in sorted((repo / 'answers' / cid).glob('*.json'))]
    check(page, ans[-1].get('choice') == 'Add people' and ans[-1].get('people') == ['Alex', 'Sam'],
          f'Collab entry: Add sends the names {ans[-1]}', failures)
    loop(loop_bin, repo, 'pull')
    out = loop(loop_bin, repo, 'collab-sync', **env)
    people = item()['collab']['people']
    links = dict(x.split(': ', 1) for x in loop(loop_bin, repo, 'collab-links', cid).splitlines())
    page.reload()
    page.wait_for_selector('.collab-person')
    rows = page.locator('.collab-person').evaluate_all('(rs) => rs.map((r) => [r.querySelector("b").textContent, r.querySelector("code").textContent])')
    check(page, 'published for Alex, Sam' in out and item()['collab']['version'] == 1
          and rows == [['Alex', links['Alex']], ['Sam', links['Sam']]]
          and page.locator('.collab-link code').inner_text() == link,
          f'Collab entry: a link per person, the open link kept, same version {rows} {out!r}', failures)
    v.goto(viewer + '.' + people[0]['token'])
    v.reload()
    v.wait_for_selector('.collab-for')
    check(v, 'For Alex' in v.locator('.collab-for').inner_text() and not v.locator('.collab-name').is_visible(),
          'Shared page: a person\'s link greets them by name and asks for no name', failures)
    v.locator('details.section', has_text='Part 2').locator('summary').click()
    v.locator('textarea[data-section="Part 2"]').fill('Default values per BC?')
    if shots:
        v.screenshot(path=f'{shots}/{label}-collab-person-page.png', full_page=True)
    v.locator('.collab-send').click()
    v.wait_for_selector('.collab-send-box .status >> text=Sent back')
    check(v, sent[-1] == {'page': c['page'], 'name': 'Alex', 'who': people[0]['token'],
                          'entries': [{'section': 'Part 2', 'text': 'Default values per BC?'}]},
          f'Shared page: a person\'s Send back carries their token {sent[-1]}', failures)
    loop(loop_bin, repo, 'collab-sync', **env)
    page.reload()
    page.wait_for_selector('.collab-group')
    groups = page.locator('.collab-group').evaluate_all('(gs) => gs.map((g) => [g.dataset.person, g.innerText])')
    check(page, [g[0] for g in groups] == ['Alex', 'Others (open link)'] and 'Default values per BC?' in groups[0][1]
          and 'Sam' in groups[1][1], f'Collab entry: what each person sent is kept apart, under their name {groups}', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-collab-people.png', full_page=True)

    page.locator('.choice-btn[data-choice="Accept and close"]').click()
    page.locator('.answer button.primary').click()
    page.locator('.given >> text=Accept and close').first.wait_for()
    loop(loop_bin, repo, 'pull')
    loop(loop_bin, repo, 'collab-sync', **env)
    v.goto(viewer)
    v.reload()
    v.wait_for_selector('.callout >> text=closed')
    check(v, v.locator('textarea').count() == 0 and v.locator('.collab-send').count() == 0,
          'Shared page: closed after Accept and close, read-only', failures)
    check(v, not verr, f'Shared page: no console errors {verr}', failures)
    page.reload()
    page.wait_for_selector('.collab-state')
    check(page, 'Closed' in page.locator('.collab-state').inner_text() and item()['status'] == 'answered',
          'Collab entry: answered and shown closed', failures)
    v.close()


def check_sending(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """T-0304: what the owner sends on an item moves it from Now to Sending at once, with what he sent, when and the session
    it waits on; it no longer counts as blocking. A response (a detail added, a new version) moves it back to Now;
    closing it takes it out of Sending for good. The ledger agrees (index `sending`, `loop sweep`)."""
    (tmp / 'sending').mkdir()
    repo = make_fixture(loop_bin, tmp / 'sending', None)
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    halves = lambda: page.locator('.halves a').all_inner_texts()
    blocking = lambda: page.locator('.tabs a', has_text='Questions').locator('.nb').all_inner_texts()

    def show(half, want):                 # the half's own row, then poll until the counts settle
        page.goto(base + '#/list/question' + (f'/{half}' if half != 'now' else ''))
        page.evaluate('window.LoopApp.route()')
        page.wait_for_selector(f'.halves a.on >> text={half.capitalize()}')
        end = time.time() + 10
        while halves() != want and time.time() < end:
            page.wait_for_timeout(200)
        return halves()

    def ask(qid, text):                   # a detail request from the item page (Enter sends)
        page.goto(base + f'#/item/{qid}')
        page.evaluate('window.LoopApp.route()')
        page.wait_for_selector(f'.item-head .id >> text={qid}')
        box = page.locator('details.detail').last
        box.locator('textarea').fill(text)
        box.locator('textarea').press('Enter')
        page.wait_for_selector('.exchange .who.pending')

    got = show('now', ['Now3', 'Sending0', 'Later0'])
    check(page, got == ['Now3', 'Sending0', 'Later0'] and blocking() == ['1'],
          f'Sending: Now / Sending / Later row, the blocking question counted {got} {blocking()}', failures)
    t0 = time.time()
    ask('Q-0001', 'Which runs failed?')
    check(page, page.locator('.item-head .badge.sending', has_text='waiting on HIGH-session-a').count() == 1,
          'Sending: the item page says it waits on its session', failures)
    got = show('now', ['Now2', 'Sending1', 'Later0'])
    check(page, got == ['Now2', 'Sending1', 'Later0'] and blocking() == [] and page.locator('.card[data-id="Q-0001"]').count() == 0,
          f'Sending: a detail request moves the item out of Now at once, and it stops counting as blocking {got} {blocking()}', failures)
    show('sending', ['Now2', 'Sending1', 'Later0'])
    card = page.locator('.card[data-id="Q-0001"]')
    page.wait_for_selector('.card .sentline >> text=You sent')
    line = card.locator('.sentline').inner_text()
    check(page, 'You sent a detail request: “Which runs failed?”' in line and 'waiting on HIGH-session-a' in line
          and card.locator('.badge.block').count() == 0 and card.locator('.laterbtn').count() == 0
          and page.locator('.halves .nb').count() == 0,
          f'Sending card: what was sent, when, who it waits on; no blocking badge ({line!r})', failures)
    check(page, page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Sending tab: no sideways scroll', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-sending.png', full_page=True)
    loop(loop_bin, repo, 'pull')
    row = {r['id']: r for r in json.loads((repo / 'index.json').read_text())['items']}['Q-0001']
    check(page, row['sending'] and not row['blocking_now'] and 'sending: 1 (waiting on their sessions)' in loop(loop_bin, repo, 'sweep'),
          'Sending: the ledger agrees (index, loop sweep)', failures)

    while time.time() - t0 < 1.2:          # the response comes after the send, to the second
        time.sleep(0.1)
    loop(loop_bin, repo, 'add-detail', 'Q-0001', '--text', 'Runs 3 and 7.')
    got = show('now', ['Now3', 'Sending0', 'Later0'])
    check(page, got == ['Now3', 'Sending0', 'Later0'] and blocking() == ['1'] and page.locator('.card[data-id="Q-0001"]').count() == 1,
          f'Sending: the response moves it back to Now, blocking again {got} {blocking()}', failures)

    ask('Q-0002', 'Is this still needed?')
    got = show('sending', ['Now2', 'Sending1', 'Later0'])
    check(page, got == ['Now2', 'Sending1', 'Later0'] and page.locator('.card[data-id="Q-0002"]').count() == 1,
          f'Sending: a second item sent on {got}', failures)
    loop(loop_bin, repo, 'close', 'Q-0002', '--reason', 'not needed')
    got = show('sending', ['Now2', 'Sending0', 'Later0'])
    check(page, got == ['Now2', 'Sending0', 'Later0'] and page.locator('.card').count() == 0,
          f'Sending: closing it takes it out for good {got}', failures)
    check(page, not errors, f'Sending: no page errors {errors}', failures)
    ctx.close()


def check_about(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """T-0309: a question posted --about an entry links it at the very top of the question page; the entry links back
    to the question (with its state) at the bottom, above Your review, before and after the owner sends their review."""
    (tmp / 'about').mkdir()
    repo = make_fixture(loop_bin, tmp / 'about', None)
    (tmp / 'about' / 'c.json').write_text(json.dumps({'title': 'Oxy calibration results', 'blocks': [{'type': 'text', 'md': 'Fit.'}]}))
    cid = loop(loop_bin, repo, 'post', 'review', '--from', 'HIGH-oxy', '--importance', 'high',
               '--spec', str(tmp / 'about' / 'c.json')).strip()
    qid = loop(loop_bin, repo, 'post', 'question', 'Which fit do we keep?', '--from', 'HIGH-oxy', '--about', cid).strip()
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base + f'#/item/{qid}')
    page.evaluate('window.LoopApp.route()')
    page.wait_for_selector(f'.item-head .id >> text={qid}')
    top = page.locator('.item-head .about-box')
    first = page.evaluate("[...document.querySelector('.item-head').children].findIndex((c) => c.classList.contains('about-box'))")
    check(page, top.count() == 1 and cid in top.inner_text() and 'Oxy calibration results' in top.inner_text() and first == 1,
          f'About: the question links its entry at the top, under the back row (position {first})', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-about-question.png')
    top.locator('a.aboutlink').click()
    page.wait_for_selector(f'.item-head .id >> text={cid}')
    asked = page.locator('section.about-box.asked')
    order = page.evaluate("(() => { const b = document.querySelector('section.about-box.asked'); const a = document.querySelector('section.answer');"
                          " return !!(b && a && b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING); })()")
    check(page, asked.count() == 1 and qid in asked.inner_text() and 'Which fit do we keep?' in asked.inner_text()
          and 'open' in asked.inner_text() and order,
          'About: the entry links back to the question, with its state, just above Your review', failures)
    page.locator('section.answer .choice-btn[data-choice="Understood"]').click()
    page.locator('section.answer button.primary').click()
    page.wait_for_selector('section.answer .after >> text=Sent.')
    after = page.locator('section.answer .asked-after a.aboutlink')
    check(page, asked.count() == 1 and after.count() == 1 and qid in after.inner_text(),
          'About: after Send review the question is still linked, also beside "Sent."', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-about-entry.png', full_page=True)
    after.click()
    page.wait_for_selector(f'.item-head .id >> text={qid}')
    check(page, page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'About: no sideways scroll', failures)
    check(page, not errors, f'About: no page errors {errors}', failures)
    ctx.close()


def check_section_comments(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """T-0460: a content entry has a comment box under each top-level section. What he types there is kept across a
    reload, sent with Send review as `sections` (also with only the no-send choice, or with nothing else), and then
    shown under its section while the boxes start empty again."""
    (tmp / 'sections').mkdir()
    repo = make_fixture(loop_bin, tmp / 'sections', None)
    spec = {'title': 'Drift review', 'page': 'content', 'blocks': [
        {'type': 'callout', 'tone': 'note', 'md': 'Two parts.'},
        {'type': 'section', 'title': 'Parsers', 'open': True, 'blocks': [{'type': 'text', 'md': 'Parsers drift.'}]},
        {'type': 'section', 'title': 'Exports', 'blocks': [{'type': 'text', 'md': 'Exports drift.'}]}]}
    (tmp / 'sections' / 'c.json').write_text(json.dumps(spec))
    cid = loop(loop_bin, repo, 'post', 'review', '--from', 'HIGH-a', '--importance', 'med',
               '--spec', str(tmp / 'sections' / 'c.json')).strip()
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base + f'#/item/{cid}')
    page.evaluate('window.LoopApp.route()')
    page.wait_for_selector(f'.item-head .id >> text={cid}')
    boxes = page.locator('details.section > .sbody > textarea.section-note')
    check(page, boxes.evaluate_all('(ts) => ts.map((t) => t.dataset.section)') == ['Parsers', 'Exports'],
          'Sections: a comment box under each section', failures)
    boxes.nth(0).fill('Show a file before and after.')
    page.reload()
    page.wait_for_selector('textarea.section-note')
    check(page, boxes.nth(0).input_value() == 'Show a file before and after.', 'Sections: a typed comment survives a reload', failures)
    page.locator('details.section').nth(1).evaluate('(d) => { d.open = true; }')
    boxes.nth(1).fill('Fine.')
    page.locator('section.answer .choice-btn[data-choice="Understood (no send)"]').click()
    if shots:
        page.screenshot(path=f'{shots}/{label}-section-comments.png', full_page=True)
    page.locator('section.answer button.primary').click()
    page.wait_for_selector('section.answer .after >> text=Sent.')
    ans = [json.loads(f.read_text()) for f in sorted((repo / 'answers' / cid).glob('*.json'))]
    got = ans[-1].get('sections') if ans else None
    check(page, got == [{'section': 'Parsers', 'text': 'Show a file before and after.'}, {'section': 'Exports', 'text': 'Fine.'}],
          f'Sections: sent as the answer\'s sections {got}', failures)
    given = page.locator('details.section .section-given').evaluate_all('(gs) => gs.map((g) => g.innerText)')
    check(page, len(given) == 2 and 'Show a file before and after.' in given[0] and 'Fine.' in given[1]
          and all(v == '' for v in boxes.evaluate_all('(ts) => ts.map((t) => t.value)')),
          f'Sections: each sent comment shows under its section and the boxes are empty again {given}', failures)
    boxes.nth(1).fill('One more on exports.')        # section text alone is enough to send
    page.locator('section.answer button.primary').click()
    page.wait_for_selector('details.section .section-given .given >> text=One more on exports.')
    check(page, page.locator('details.section .section-given .given').count() == 3,
          'Sections: a second send adds to what shows under the section', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-section-comments-sent.png', full_page=True)
    check(page, page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Sections: no sideways scroll', failures)
    check(page, not errors, f'Sections: no page errors {errors}', failures)
    ctx.close()


def check_issues(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """The Issues tab beside Questions and Review: needs-review issues count red on the tab and come first; a choice is
    saved as issue_requests/<stamp>.json and the issue stops counting red. The triage owl sits at the Tree's right edge
    and its tap shows the counts with a link to the tab."""
    (tmp / 'issues').mkdir()
    repo = make_fixture(loop_bin, tmp / 'issues', None)
    owl = 'issue-triage-owl'
    row = lambda repo_, n, title, triage, nr=False, easy=False, note=None, assignees=(), by=None: {
        'key': f'{repo_}#{n}', 'repo': repo_, 'gh': f'o/{repo_}', 'number': n, 'title': title,
        'url': f'https://github.com/o/{repo_}/issues/{n}', 'author': 'someone', 'created': '2026-11-20T00:00:00Z',
        'updated': '2026-11-21T00:00:00Z', 'comments': 0, 'labels': [], 'triage': triage, 'needs_review': nr, 'easy': easy,
        'note': note, 'owner_note': 'look at it' if by == 'owner' else None, 'decided_by': by,
        'assignees': list(assignees)}
    rows = [row('CA', 600, 'Remove the pulmonary circuit added when the heart has one output', 'v1.0.0', nr=True,
                note='Changes existing models: your call'),
            row('CA', 514, 'Invalid escape sequence', 'next', easy=True, note='One-character fix'),
            row('WebApp', 435, 'Update all uses of actions in workflows', 'next', easy=True),
            row('WebApp', 406, 'Create an MCP server', 'v2.0.0'),
            row('WebApp', 999, 'A brand new issue', None, nr=True),
            row('WebApp', 482, 'Someone else is on it', None, nr=True, assignees=['someone']),
            row('CA', 601, 'The owner wrote, the owl has not answered', 'next', by='owner')]
    (repo / 'state').mkdir(exist_ok=True)
    (repo / 'state' / 'issues.json').write_text(json.dumps({
        'generated': '2026-12-01T10:00:00+13:00', 'fetched': '2026-12-01T10:00:00+13:00', 'owner': owl,
        'repos': {'CA': 'o/CA', 'WebApp': 'o/WebApp'},
        'counts': {'open': 7, 'needs_review': 2, 'untriaged': 1, 'next': 2, 'later': 2, 'easy': 2, 'assigned': 1},
        'issues': rows}))
    stp = repo / 'state' / 'status.json'
    st = json.loads(stp.read_text()) if stp.exists() else {'generated': '2026-12-01T10:00:00+13:00', 'usage': {}, 'agents': []}
    st['agents'] = [*st.get('agents', []), {'name': owl, 'job': 'owl1', 'state': 'working', 'running': True, 'items': 0,
                                            'updated': '2026-12-01T09:00:00+13:00'}]
    stp.write_text(json.dumps(st))
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    page.clock.install()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base + '#/list/question')
    page.evaluate('window.LoopApp.route()')
    page.wait_for_selector('.tabs a.tissues')
    tab = page.locator('.tabs a.tissues')
    names = page.evaluate("[...document.querySelectorAll('nav.tabs > a')].map((a) => a.className.split(' ')[0] || a.getAttribute('href'))")
    check(page, tab.locator('.nb').inner_text() == '2' and tab.locator('.n').text_content() == '7' and names[-1] == 'tissues'
          and page.evaluate("document.querySelector('.tabs a.tissues').getBoundingClientRect().right <= innerWidth"),
          f'Issues: a tab after Questions and Review, 7 open with 2 in red (not the assigned or sent ones), all on screen ({names})',
          failures)
    tab.click()
    page.wait_for_selector('section.card.issue')
    keys = page.evaluate("[...document.querySelectorAll('section.card.issue')].map((c) => c.dataset.issue)")
    check(page, keys == ['CA#600', 'WebApp#999'] and page.locator('.switch button.on').inner_text().startswith('Needs review'),
          f'Issues: opens on Needs review, those two only ({keys})', failures)
    card = page.locator('section.card.issue[data-issue="CA#600"]')
    check(page, 'v1.0.0' in card.inner_text() and 'your call' in card.inner_text()
          and card.locator('a.ititle').get_attribute('href') == 'https://github.com/o/CA/issues/600',
          'Issues: a card shows the triage, the owl\'s note and links the GitHub issue', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-issues.png', full_page=True)
    card.locator('button >> text=Decide…').click()
    card.locator('.idecide button[data-v="next"]').click()
    card.locator('.idecide textarea').fill('do it in 0.8.1')
    # The note is a draft: a redraw (as a refresh does) and a reload keep it, with its box open.
    page.evaluate('window.LoopApp.route()')
    page.wait_for_selector('section.card.issue[data-issue="CA#600"] .idecide:not([hidden]) textarea')
    kept = card.locator('.idecide textarea').input_value()
    page.reload()
    page.wait_for_selector('section.card.issue[data-issue="CA#600"] .idecide:not([hidden]) textarea')
    check(page, kept == 'do it in 0.8.1' and card.locator('.idecide textarea').input_value() == 'do it in 0.8.1',
          f'Issues: a typed note survives a redraw and a reload ({kept!r})', failures)
    # While a box has focus, the poll does not redraw the page (a changed ledger would); once it is left, it does.
    marked = "(() => { const c = document.querySelector('section.card.issue[data-issue=\"CA#600\"]'); return c && c.dataset.mark; })()"
    card.locator('.idecide textarea').focus()
    page.evaluate("document.querySelector('section.card.issue[data-issue=\"CA#600\"]').dataset.mark = 'same'")
    (repo / 'state' / 'ping.json').write_text('{"n": 1}')
    page.clock.run_for(61_000)
    page.wait_for_timeout(500)
    kept_focus = page.evaluate(marked) == 'same' and page.evaluate("document.activeElement.tagName") == 'TEXTAREA'
    page.evaluate('document.activeElement.blur()')
    (repo / 'state' / 'ping.json').write_text('{"n": 2}')
    page.clock.run_for(61_000)
    for _ in range(50):                                   # wait_for_function evaluates a string, which the CSP refuses
        if not page.evaluate(marked):
            break
        page.wait_for_timeout(100)
    check(page, kept_focus and not page.evaluate(marked),
          'Issues: the poll waits while the owner types, and redraws once they leave the box', failures)
    card.locator('.idecide button[data-v="next"]').click()
    card.locator('.idecide button.isend').click()
    page.wait_for_selector('.tabs a.tissues .nb >> text=1')
    sent = [json.loads(f.read_text()) for f in sorted((repo / 'issue_requests').glob('*.json'))]
    check(page, len(sent) == 1 and sent[0]['issue'] == 'CA#600' and sent[0]['triage'] == 'next' and sent[0]['reviewed']
          and sent[0]['text'] == 'do it in 0.8.1',
          f'Issues: Send saves the choice for the ledger and the red count drops to 1 ({sent})', failures)
    # Sent: what the owner sent waits there for the owl's answer, also after a reload; it leaves Next release.
    page.goto(base + '#/issues/sent')
    page.wait_for_selector('section.card.issue')
    sent_keys = lambda: page.evaluate("[...document.querySelectorAll('section.card.issue')].map((c) => c.dataset.issue)")
    first = sent_keys()
    page.reload()
    page.wait_for_selector('section.card.issue')
    second = sent_keys()
    nxt = page.locator('.switch').first.locator('button', has_text='Next release').inner_text()
    check(page, sorted(first) == ['CA#600', 'CA#601'] and sorted(second) == sorted(first) and nxt == 'Next release (2)'
          and page.locator('section.card.issue.blocking').count() == 0,
          f'Issues: Sent holds what was sent and what the owl has not answered, after a reload too ({first}, {second}, {nxt})',
          failures)
    mine = page.locator('section.card.issue[data-issue="CA#601"] .who', has_text='You:').all_inner_texts()
    check(page, mine == ['You: look at it'], f'Issues: the owner\'s note (owner_note, decided by "owner") shows as yours {mine}', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-issues-sent.png', full_page=True)
    page.goto(base + '#/issues/all')
    page.wait_for_selector('h3.irepo')
    check(page, page.locator('section.card.issue').count() == 7 and page.locator('h3.irepo').count() == 2,
          'Issues: All lists every issue, grouped by repo', failures)
    page.goto(base + '#/issues/assigned')
    page.wait_for_selector('section.card.issue')
    keys = page.evaluate("[...document.querySelectorAll('section.card.issue')].map((c) => c.dataset.issue)")
    badge = page.locator('section.card.issue .badge.iassigned').inner_text()
    untri = page.locator('.switch button', has_text='Untriaged').inner_text()
    check(page, keys == ['WebApp#482'] and badge == 'assigned: someone' and untri == 'Untriaged (1)'
          and page.locator('section.card.issue.blocking').count() == 0,
          f'Issues: Assigned holds only the assigned issue, not red, and it is out of Untriaged ({keys}, {badge}, {untri})',
          failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-issues-assigned.png', full_page=True)
    check(page, page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Issues: no sideways scroll', failures)
    page.goto(base + '#/hive')
    page.wait_for_selector('svg .owl')
    box = page.evaluate("(() => { const o = document.querySelector('svg .owl').getBoundingClientRect();"
                        " const hits = [...document.querySelectorAll('[data-k=cluster], [data-k=honey]')].map((h) => h.getBoundingClientRect().right);"
                        " const c = document.querySelector('.gview .hive .comb').getBoundingClientRect();"
                        " return {o: o.left, hive: Math.max(...hits), top: o.top - c.top, foot: c.bottom - o.bottom}; })()")
    check(page, box['o'] >= box['hive'] and abs(box['top']) < 3 and box['foot'] > 0,
          f'Tree: the triage session\'s web hangs from the bough, right of every cluster and the flowers ({box})', failures)
    page.locator('[data-k="owl"]').dispatch_event('click')
    page.wait_for_selector('.owlissues')
    info = page.locator('.owlissues').inner_text()
    check(page, '2 need your review' in info or '1 need your review' in info, f'Tree: the owl\'s tap shows the counts ({info})', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-tree-owl.png')
    check(page, not errors, f'Issues: no page errors {errors}', failures)
    ctx.close()


def check_themes(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """The Hive tab's theme (settings.json `theme`, themes/README.md): the hive by default, its vocabulary naming the tab;
    a theme that does not exist falls back to the hive with a notice. By day a session's info line says nothing of
    sleep."""
    (tmp / 'themes').mkdir()
    repo = make_fixture(loop_bin, tmp / 'themes', None)
    (repo / 'state').mkdir(exist_ok=True)
    stp = repo / 'state' / 'status.json'
    st = json.loads(stp.read_text()) if stp.exists() else {'generated': '2026-12-03T10:00:00+13:00', 'usage': {}}
    row = lambda name, **x: {'name': name, 'job': name.lower()[:8], 'state': 'working', 'running': True, 'items': [],
                             'updated': '2026-12-03T09:00:00+13:00', **x}
    st['agents'] = [row('HIGH-a'), row('LOOP', loop=True)]
    stp.write_text(json.dumps(st))
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base + '#/tasks')
    page.wait_for_selector('h2.permh')
    tab = page.locator('.meta a[data-meta="hive"]').inner_text()
    note = page.locator('h2.permh + p.who').inner_text()
    check(page, tab == 'Hive' and note.endswith('the flowers on the Hive tab are the tasks queued or under way.'),
          f'Themes: the hive by default, its words name the tab and the Tasks tab\'s flowers ({tab!r}, {note!r})', failures)
    page.goto(base + '#/hive')
    page.wait_for_selector('.gview .hive .hits [data-k="cluster"]')
    check(page, page.locator('.themenotice').count() == 0 and page.locator('link.theme-css.theme-hive').count() == 1,
          'Themes: the hive mounts with its stylesheet, no notice', failures)
    names = page.evaluate("[...document.querySelectorAll('.gview .hive text')].map((t) => t.textContent)")
    page.locator(f'.gview .hive .hits g[data-k="cluster"][data-i="{names.index("HIGH-a")}"] rect').last.dispatch_event('click')
    page.wait_for_selector('.hinfo .hmood')
    info = page.locator('.hinfo').inner_text()
    check(page, 'high priority cluster' in info and page.locator('.hinfo .hsleep').count() == 0,
          f'Themes: by day a session\'s info line has its role in the theme\'s words and no sleep line ({info[:120]!r})', failures)
    # The ant farm: settings.json's "theme" is the only change. Its words name the tab, its farm mounts with its own
    # stylesheet, and a tapped anthill's info line uses its words.
    (repo / 'settings.json').write_text(json.dumps({'theme': 'antfarm'}))
    page.goto(base + '#/tasks')
    page.reload()
    page.wait_for_selector('h2.permh')
    tab = page.locator('.meta a[data-meta="hive"]').inner_text()
    note = page.locator('h2.permh + p.who').inner_text()
    check(page, tab == 'Farm' and note.endswith('the fruit pile on the Farm tab is the tasks queued or under way.'),
          f'Themes: the ant farm\'s words name the tab and the Tasks tab\'s fruit pile ({tab!r}, {note!r})', failures)
    page.goto(base + '#/hive')
    page.wait_for_selector('.gview .farm .hits [data-k="hill"]')
    check(page, page.locator('.themenotice').count() == 0 and page.locator('link.theme-css.theme-antfarm').count() == 1
          and page.locator('link.theme-css.theme-hive').count() == 0 and page.locator('.gview .hive').count() == 0,
          'Themes: the ant farm mounts with its stylesheet alone, no hive, no notice', failures)
    names = page.evaluate("[...document.querySelectorAll('.gview .farm text')].map((t) => t.textContent)")
    page.locator(f'.gview .farm .hits g[data-k="hill"][data-i="{names.index("HIGH-a")}"] rect').last.dispatch_event('click')
    page.wait_for_selector('.hinfo .hmood')
    info = page.locator('.hinfo').inner_text()
    check(page, 'high priority anthome' in info, f'Themes: a tapped anthill\'s info line is in the farm\'s words ({info[:120]!r})', failures)
    legend = page.locator('.hlegend').inner_text() if page.locator('.hlegend').count() else ''
    check(page, 'Rock' in legend and 'Tunnels' in legend and 'Flowers' not in legend,
          f'Themes: the legend is the farm\'s ({legend[:120]!r})', failures)
    ants = page.evaluate("[...document.querySelectorAll('.gview .ant:not([data-still])')].map((a) => a.getAttribute('transform'))")
    page.wait_for_timeout(400)
    moved = page.evaluate("[...document.querySelectorAll('.gview .ant:not([data-still])')].map((a) => a.getAttribute('transform'))")
    check(page, len(ants) > 0 and ants != moved, f'Themes: the farm\'s ants walk ({len(ants)} ants)', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-theme-antfarm.png')
    # A theme that is not there: the hive, with a notice saying why.
    (repo / 'settings.json').write_text(json.dumps({'theme': 'nosuch'}))
    page.reload()
    page.wait_for_selector('.gview .hive .hits [data-k="cluster"]')
    notice = page.locator('.themenotice').inner_text() if page.locator('.themenotice').count() else ''
    check(page, 'there is no theme "nosuch"' in notice and 'showing the hive' in notice,
          f'Themes: an unknown theme falls back to the hive with a notice ({notice!r})', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-theme-fallback.png')
    check(page, not errors, f'Themes: no page errors {errors}', failures)
    ctx.close()


def check_priorities(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """The Status tab: each session (not LOOP) has a high / med / low control showing its priority (the store's, else
    its name's prefix). A tap saves priority_requests/<stamp>.json, shows at once (the choice, "sent", the new order)
    and keeps showing after a reload; once the ledger's store has it, "sent" goes."""
    (tmp / 'prio').mkdir()
    repo = make_fixture(loop_bin, tmp / 'prio', None)
    (repo / 'state').mkdir(exist_ok=True)
    (repo / 'state' / 'priorities.json').write_text(json.dumps(
        {'cam-x': {'priority': 'high', 'set_at': '2026-12-03T00:00:00Z', 'set_by': 'LOOP'}}))
    stp = repo / 'state' / 'status.json'
    st = json.loads(stp.read_text()) if stp.exists() else {'generated': '2026-12-03T10:00:00+13:00', 'usage': {}}
    row = lambda name, **x: {'name': name, 'job': name.lower()[:8], 'state': 'working', 'running': True, 'items': [],
                             'updated': '2026-12-03T09:00:00+13:00', **x}
    st['agents'] = [row('HIGH-a'), row('IMPLEMENT-z'), row('LOW-b'), row('cam-x'), row('LOOP', loop=True)]
    stp.write_text(json.dumps(st))
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base + '#/status')
    page.wait_for_selector('.aprio')
    order = lambda: page.evaluate("[...document.querySelectorAll('.agent.working .aprio')].map((d) => d.dataset.agent)")
    on = lambda name: page.evaluate(f"(document.querySelector('.aprio[data-agent=\"{name}\"] button.on') || {{}}).textContent")
    first = order()
    check(page, first == ['IMPLEMENT-z', 'HIGH-a', 'cam-x', 'LOW-b'] and on('cam-x') == 'high' and on('HIGH-a') == 'high'
          and on('LOW-b') == 'low' and page.locator('.agent.working').count() == 5,
          f'Priorities: a control per session but LOOP, showing the stored priority or the name\'s; IMPLEMENT first ({first})',
          failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-status-priorities.png', full_page=True)
    page.locator('.aprio[data-agent="HIGH-a"] button[data-p="low"]').click()
    page.wait_for_selector('.aprio[data-agent="HIGH-a"] button.on[data-p="low"]')
    sent = [json.loads(f.read_text()) for f in sorted((repo / 'priority_requests').glob('*.json'))]
    text = page.locator('.aprio[data-agent="HIGH-a"]').inner_text()
    check(page, len(sent) == 1 and sent[0]['session'] == 'HIGH-a' and sent[0]['priority'] == 'low' and 'sent' in text
          and order() == ['IMPLEMENT-z', 'cam-x', 'HIGH-a', 'LOW-b'],
          f'Priorities: a tap saves the request and shows at once, marked sent, in the new order ({sent}, {order()})', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-status-priority-sent.png', full_page=True)
    page.reload()
    page.wait_for_selector('.aprio[data-agent="HIGH-a"]')
    check(page, on('HIGH-a') == 'low' and 'sent' in page.locator('.aprio[data-agent="HIGH-a"]').inner_text(),
          'Priorities: the sent choice survives a reload', failures)
    # The ledger applies it (loop status): the store has it, the request is gone.
    (repo / 'state' / 'priorities.json').write_text(json.dumps(
        {'cam-x': {'priority': 'high', 'set_at': '2026-12-03T00:00:00Z', 'set_by': 'LOOP'},
         'HIGH-a': {'priority': 'low', 'set_at': sent[0]['at'], 'set_by': 'owner'}}))
    for f in (repo / 'priority_requests').glob('*.json'):
        f.unlink()
    page.reload()
    page.wait_for_selector('.aprio[data-agent="HIGH-a"]')
    check(page, on('HIGH-a') == 'low' and 'sent' not in page.locator('.aprio[data-agent="HIGH-a"]').inner_text()
          and order() == ['IMPLEMENT-z', 'cam-x', 'HIGH-a', 'LOW-b'],
          'Priorities: once applied, "sent" goes and the order stays', failures)
    check(page, page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Priorities: no sideways scroll', failures)
    check(page, not errors, f'Priorities: no page errors {errors}', failures)
    ctx.close()

def check_receipts(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """A message box lists the last three messages sent to its agent, newest first, each with its delivery state from
    state/message_receipts.json (waiting, delivered, not delivered and why); its summary carries the newest one's
    state. A send adds its message at once. On the Hive tab the open box follows the ledger without a redraw."""
    (tmp / 'rcpt').mkdir()
    repo = make_fixture(loop_bin, tmp / 'rcpt', None)
    stp = repo / 'state' / 'status.json'
    st = json.loads(stp.read_text())
    row = lambda name, **x: {'name': name, 'job': name.lower()[:8], 'state': 'working', 'running': True, 'items': [],
                             'updated': '2026-12-03T09:00:00+13:00', **x}
    st['agents'] = [row('HIGH-a'), row('LOW-b'), row('LOOP', loop=True)]
    stp.write_text(json.dumps(st))
    now = dt.datetime.now(dt.timezone.utc)
    iso = lambda mins_ago: (now - dt.timedelta(minutes=mins_ago)).isoformat()

    def message(mins_ago, text, tag):
        at = now - dt.timedelta(minutes=mins_ago)
        rel = f'messages/high-a/{at.strftime("%Y%m%dT%H%M%SZ")}-{tag}.json'
        (repo / rel).parent.mkdir(parents=True, exist_ok=True)
        (repo / rel).write_text(json.dumps({'id': 'high-a', 'kind': 'message', 'to': 'HIGH-a', 'text': text, 'images': [], 'at': at.isoformat()}))
        return rel

    def receipts(r):
        (repo / 'state/message_receipts.json').write_text(json.dumps({'generated': iso(0), 'receipts': r}))

    m1 = message(300, 'the first one', 'aa1')
    m2 = message(120, 'the second one', 'aa2')
    m3 = message(60, 'the third one', 'aa3')
    m4 = message(1.6, 'the fourth one\nits second line', 'aa4')         # 1.6 and 57.6: read as 2 and 58 min for the next 50 s
    (repo / m4.replace('.json', '-0.png')).write_bytes(b'png')          # an image sent with it is not a message
    known = {m1: {'state': 'delivered', 'at': iso(299)}, m2: {'state': 'failed', 'why': 'a permission prompt is open'},
             m3: {'state': 'delivered', 'at': iso(57.6)}}
    receipts(known)
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    BOX = 'details.amsg[data-agent="HIGH-a"]'
    rows = lambda: page.locator(f'{BOX} .msentrow').evaluate_all(
        "(xs) => xs.map((x) => [x.dataset.state, x.querySelector('.mtext').textContent, x.querySelector('.mstate').textContent])")
    page.goto(base + '#/status')
    page.wait_for_selector(BOX)
    closed = [page.locator(f'{BOX} summary').inner_text(), page.locator('details.amsg[data-agent="LOW-b"] summary').inner_text(),
              page.locator('details.amsg[data-agent="LOW-b"] .msentrow').count()]
    check(page, closed == ['Message HIGH-a · waiting to be delivered', 'Message LOW-b', 0],
          f'Receipts: a closed box says what became of its newest message; a session never messaged has nothing ({closed})', failures)
    page.locator(f'{BOX} summary').click()
    for text in ('the fourth one', 'the third one', 'the second one'):
        page.locator(f'{BOX} .mtext', has_text=text).wait_for()
    got = rows()
    check(page, got == [['waiting', 'the fourth one', 'Waiting to be delivered · sent 2 min ago'],
                        ['delivered', 'the third one', 'Delivered 58 min ago'],
                        ['failed', 'the second one', 'Not delivered: a permission prompt is open']],
          f'Receipts: the last three messages under the box, newest first, each with its first line and its state ({got})', failures)
    if shots:
        page.locator(BOX).scroll_into_view_if_needed()
        page.locator('.agent', has=page.locator(BOX)).screenshot(path=f'{shots}/{label}-receipts.png')
    page.locator(f'{BOX} textarea').fill('Do it now')
    page.locator(f'{BOX} button.primary').click()
    page.wait_for_selector(f'{BOX} .status >> text=Sent')
    page.locator(f'{BOX} .mtext', has_text='Do it now').wait_for()
    got = rows()
    check(page, [x[:2] for x in got] == [['waiting', 'Do it now'], ['waiting', 'the fourth one'], ['delivered', 'the third one']]
          and got[0][2] == 'Waiting to be delivered · sent 1 min ago',
          f'Receipts: a sent message is listed at once, waiting ({got})', failures)
    new = next(f'messages/high-a/{f.name}' for f in (repo / 'messages/high-a').glob('*.json')
               if json.loads(f.read_text())['text'] == 'Do it now')
    receipts({**known, new: {'state': 'delivered', 'at': dt.datetime.now(dt.timezone.utc).isoformat()}})
    page.reload()
    page.wait_for_selector(f'{BOX} .mlast.delivered')
    summary = page.locator(f'{BOX} summary').inner_text()
    page.locator(f'{BOX} summary').click()
    page.locator(f'{BOX} .mtext', has_text='Do it now').wait_for()
    got = rows()
    check(page, summary == 'Message HIGH-a · delivered 1 min ago' and got[0] == ['delivered', 'Do it now', 'Delivered 1 min ago']
          and got[1][0] == 'waiting', f'Receipts: once the loop has delivered it, the box and its summary say so ({summary!r}, {got})', failures)
    check(page, page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Receipts: no sideways scroll', failures)
    # While usage is held, a waiting message that was not ticked Urgent says it is held.
    (repo / 'state/usage.json').write_text(json.dumps({'pct': 95, 'resets': 'Nov 26, 7am (Pacific/Auckland)', 'at': int(time.time()), 'held': True}))
    page.reload()
    page.wait_for_selector('#held:not([hidden])')
    page.locator(f'{BOX}:not([open]) summary').click()
    page.locator(f'{BOX} .mstate.waiting', has_text='held until the usage reset').wait_for()
    got = rows()
    check(page, got[1][0] == 'waiting' and got[1][2].endswith(' · held until the usage reset') and 'held' not in got[0][2],
          f'Receipts: held usage is named on a waiting message ({got})', failures)
    (repo / 'state/usage.json').unlink()
    # The Hive tab: the poll does not redraw a tapped cluster's open box, so the box reads the new receipts in place.
    hive = ctx.new_page()
    hive.clock.install()
    hive.on('pageerror', lambda e: errors.append(str(e)))
    hive.goto(base + '#/hive')
    F = '.gview .hive'
    hive.wait_for_selector(f'{F} .hits g[data-k="cluster"]')
    names = hive.evaluate(f"[...document.querySelectorAll('{F} text')].map((t) => t.textContent)")
    hive.locator(f'{F} .hits g[data-k="cluster"][data-i="{names.index("HIGH-a")}"] rect').last.dispatch_event('click')
    HBOX = f'.hinfo {BOX}'
    hive.locator(f'{HBOX} .mtext', has_text='the fourth one').wait_for()
    before = hive.locator(f'{HBOX} .msentrow').evaluate_all('(xs) => xs.map((x) => x.dataset.state)')
    hive.evaluate("(sel) => { document.querySelector(sel).dataset.mark = 'same'; }", HBOX)
    receipts({**known, new: {'state': 'delivered', 'at': iso(0)}, m4: {'state': 'failed', 'why': 'no such session; left for LOOP'}})
    hive.clock.run_for(61_000)
    hive.locator(f'{HBOX}[data-mark="same"] .msentrow[data-state="failed"]').wait_for()
    after = hive.locator(f'{HBOX}[data-mark="same"] .msentrow').evaluate_all(
        "(xs) => xs.map((x) => [x.dataset.state, x.querySelector('.mstate').textContent])")
    check(hive, before == ['delivered', 'waiting', 'delivered'] and [x[0] for x in after] == ['delivered', 'failed', 'delivered']
          and after[1][1] == 'Not delivered: no such session; left for LOOP',
          f'Receipts: on the Hive tab the open box follows the receipts without a redraw ({before} -> {after})', failures)
    if shots:
        hive.locator('.hinfo').scroll_into_view_if_needed()
        hive.screenshot(path=f'{shots}/{label}-receipts-hive.png')
    # The session's reply. A message whose turn is under way says so; once the turn has ended its reply is under it:
    # the opening, and the rest on a tap. A reply shown whole stays whole when the box next follows the ledger.
    reply = ('The tab is renamed to **Hive**.\n\n- the legend\n- the hints\n\n' + 'Then the checks ran. ' * 20
             + '\n\nSee `' + 'x' * 120 + '`.\n\nLast line of the reply.')
    replied = {**known, m4: {'state': 'failed', 'why': 'no such session; left for LOOP'},
               m3: {'state': 'delivered', 'at': iso(57.6), 'started': iso(57.6), 'reply': {'at': iso(5), 'text': reply, 'cut': True}}}
    receipts({**replied, new: {'state': 'delivered', 'at': iso(0), 'started': iso(0)}})
    hive.clock.run_for(61_000)
    R = f'{HBOX}[data-mark="same"] .msentrow[data-state="replied"]'
    hive.locator(f'{R} .mreply').wait_for()
    shown = lambda: hive.locator(f'{HBOX} .msentrow').evaluate_all(
        "(xs) => xs.map((x) => [x.dataset.state, x.querySelector('.mstate').textContent, x.querySelectorAll('.mreply').length])")
    got = shown()
    head = hive.locator(f'{HBOX} summary').inner_text()
    check(hive, [x[0] for x in got] == ['working', 'failed', 'replied'] and [x[2] for x in got] == [0, 0, 1]
          and re.fullmatch(r'Delivered \d+ min ago, working on it', got[0][1]) and re.fullmatch(r'Replied \d+ min ago', got[2][1])
          and head == 'Message HIGH-a · working on it',
          f'Reply: a message says its turn is under way, then that the session replied ({got}, {head!r})', failures)
    view = lambda: hive.locator(f'{R} .mreply').evaluate(
        "(x) => [x.querySelector('.md').innerText, x.querySelector('button').textContent, x.querySelector('button').getAttribute('aria-expanded'),"
        " x.querySelector('.who').hidden, x.querySelectorAll('.md strong, .md li').length, x.scrollWidth <= x.clientWidth + 1]")
    text, button, expanded, cut_hidden, marks, fits = view()
    check(hive, text.startswith('The tab is renamed to Hive.') and 'the hints' in text and 'Then the checks ran' not in text
          and [button, expanded, cut_hidden, marks] == ['Show the rest', 'false', True, 3],
          f'Reply: its opening is under the message, with a button for the rest ({text!r}, {button!r}, {expanded}, {cut_hidden}, {marks})', failures)
    hive.locator(f'{R} .mreply button').click()
    text, button, expanded, cut_hidden, marks, fits = view()
    check(hive, text.rstrip().endswith('Last line of the reply.') and [button, expanded, cut_hidden, fits] == ['Show less', 'true', False, True],
          f'Reply: the button shows all of it, says where the loop cut it, and it fits the box ({text[-40:]!r}, {button!r}, {expanded}, {cut_hidden}, {fits})', failures)
    if shots:
        hive.locator(HBOX).screenshot(path=f'{shots}/{label}-reply.png')
    receipts({**replied, new: {'state': 'delivered', 'at': iso(0), 'started': iso(0), 'reply': {'at': iso(0), 'text': ''}}})
    hive.clock.run_for(61_000)
    hive.locator(f'{HBOX}[data-mark="same"] .msentrow[data-state="replied"]').nth(1).wait_for()
    got, (text, button, *_) = shown(), view()
    check(hive, re.fullmatch(r'Finished \d+ min ago without a reply', got[0][1]) and got[0][2] == 0
          and text.rstrip().endswith('Last line of the reply.') and button == 'Show less',
          f'Reply: a turn that ended without text says so; a reply shown whole stays whole when the box redraws ({got}, {button!r})', failures)
    check(page, not errors, f'Receipts: no page errors {errors}', failures)
    ctx.close()


def check_interactive_row(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """An interactive session's row (kind "interactive", job null: a VS Code or terminal session the loop cannot type
    into) has no message box on the Status tab or in the Hive tab's info, but a line saying to write to it there."""
    (tmp / 'inter').mkdir()
    repo = make_fixture(loop_bin, tmp / 'inter', None)
    stp = repo / 'state' / 'status.json'
    st = json.loads(stp.read_text())
    row = lambda name, **x: {'name': name, 'job': name.lower()[:8], 'state': 'working', 'running': True, 'items': [],
                             'updated': '2026-12-10T09:00:00+13:00', **x}
    st['agents'] = [row('LOOP', loop=True), row('HIGH-a'), row('agent-loop-48', job=None, kind='interactive')]
    stp.write_text(json.dumps(st))
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base + '#/status')
    page.wait_for_selector('.agent .amsg')
    inter = page.locator('.agent', has=page.locator('b', has_text='agent-loop-48'))
    check(page, inter.locator('.amsg').count() == 0 and 'write to it there' in inter.locator('.anomsg').inner_text()
          and page.locator('.agent', has=page.locator('b', has_text='HIGH-a')).locator('.amsg').count() == 1,
          'Interactive row: no message box on Status, a line saying to write to it in VS Code / the terminal', failures)
    page.goto(base + '#/hive')
    page.wait_for_selector('.gview .hive .hits [data-k="cluster"]')
    names = page.evaluate("[...document.querySelectorAll('.gview .hive text')].map((t) => t.textContent)")
    hit = next(i for i, n in enumerate(names) if n.startswith('agent-loop'))
    page.locator(f'.gview .hive .hits g[data-k="cluster"][data-i="{hit}"] rect').last.dispatch_event('click')
    page.wait_for_selector('.hinfo .hmood')
    check(page, page.locator('.hinfo .amsg').count() == 0 and 'write to it there' in page.locator('.hinfo .anomsg').inner_text(),
          'Interactive row: the Hive info says the same, with no message box', failures)
    check(page, not errors, f'Interactive row: no page errors {errors}', failures)
    ctx.close()


def check_new_ledger(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """A file the ledger does not have yet is not a sign-in fault: a data store with no index.json (no `loop post`
    yet) and one with no state/status.json (no `loop status` yet) say which file is missing and what writes it,
    and stay signed in. A wrong token still goes to Sign in."""
    repo = tmp / 'new' / 'repo'
    repo.mkdir(parents=True)
    (repo / 'README.md').write_text('# the data store\n')
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    page.goto(base + '#/list')
    page.wait_for_selector('#main .warn')
    text = page.locator('#main').inner_text()
    check(page, 'no index.json yet' in text and 'loop post' in text and page.locator('.settings').count() == 0,
          f'empty data store: says index.json is missing and what writes it, no Sign in ({text!r})', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-new-ledger.png')
    loop(loop_bin, repo, 'post', 'question', 'Does the loop work?', '--from', 'me')
    page.locator('#main button', has_text='Try again').click()
    page.wait_for_selector('.card')
    check(page, page.locator('.card .id').first.inner_text() == 'Q-0001', 'after the first post: the board shows it', failures)
    page.goto(base + '#/status')
    page.wait_for_selector('#main .warn')
    text = page.locator('#main').inner_text()
    check(page, 'no state/status.json yet' in text and 'loop status' in text and page.locator('.settings').count() == 0,
          f'no status yet: says state/status.json is missing and what writes it, no Sign in ({text!r})', failures)
    ctx.close()
    ctx = browser.new_context(viewport=vp)
    ctx.add_init_script("try { localStorage.setItem('loop.token','wrong-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    page.goto(base + '#/list')
    page.wait_for_selector('.settings')
    check(page, 'Check the token and repository' in page.locator('.settings').inner_text(), 'wrong token: Sign in, as before', failures)
    ctx.close()


def check_usage_stale(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """The Status tab's usage card says how old its reading is (status.json usage.at: "read 3 h ago"). When the last
    reading failed (usage.stale: why), the figures shown are the older ones: dimmed, with the why above them."""
    (tmp / 'ustale').mkdir()
    repo = make_fixture(loop_bin, tmp / 'ustale', None)
    stp = repo / 'state' / 'status.json'
    st = json.loads(stp.read_text())
    st['usage']['at'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - 3 * 3600))
    st['usage'].pop('stale', None)
    stp.write_text(json.dumps(st))
    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base + '#/status')
    page.wait_for_selector('.status-card.usage .ulimit')
    card = page.locator('.status-card.usage')
    check(page, card.locator('.uread').inner_text() == 'read 3 h ago' and card.locator('.ustale').count() == 0
          and 'stale' not in card.get_attribute('class'),
          f'Usage: says how old the reading is, not stale ({card.locator(".uread").inner_text()!r})', failures)
    st['usage']['stale'] = 'Please run /login to sign in again.'
    stp.write_text(json.dumps(st))
    page.locator('#refresh').click()
    page.wait_for_selector('.status-card.usage.stale .ustale')
    why = card.locator('.ustale').inner_text()
    dim = page.evaluate("getComputedStyle(document.querySelector('.status-card.usage .ulimit')).opacity")
    check(page, why == 'Not updated: the last reading failed. Please run /login to sign in again.' and dim == '0.5'
          and card.locator('.uread').inner_text() == 'read 3 h ago',
          f'Usage: a failed reading dims the old figures and says why ({why!r}, opacity {dim})', failures)
    if shots:
        card.screenshot(path=f'{shots}/{label}-usage-stale.png')
    check(page, not errors, f'Usage: no page errors {errors}', failures)
    ctx.close()


# A stand-in for the browser's Notification: permission kept in localStorage (test.perm), each notification shown
# added to localStorage test.notes, so both survive a reload. try: sandboxed frames have no storage.
NOTIFY_STUB = """try { (() => {
  const notes = () => JSON.parse(localStorage.getItem('test.notes') || '[]');
  class N { constructor(title, o) { localStorage.setItem('test.notes', JSON.stringify([...notes(), { title, body: (o || {}).body, tag: (o || {}).tag }])); } }
  N.permission = localStorage.getItem('test.perm') || 'default';
  N.requestPermission = async () => { localStorage.setItem('test.perm', 'granted'); N.permission = 'granted'; return 'granted'; };
  window.Notification = N;
})(); } catch (e) {}"""


def check_login(browser, base, loop_bin, tmp, vp, label, shots, failures):
    """The Claude login expired (status.json login {expired, since, sessions}; rows why "login expired"): a banner on
    every tab with /login on its own line, the sessions and since when; "(!) " before the page title; the rows say
    "login expired" apart from waiting on the owner. One notification per expiry (its since), once allowed through
    "Notify me" (never asked on load). A status without the block, or expired false, shows none of it."""
    (tmp / 'login').mkdir()
    repo = make_fixture(loop_bin, tmp / 'login', None)
    stp = repo / 'state' / 'status.json'
    plain = json.loads(stp.read_text())
    plain.pop('login', None)
    row = lambda name, **x: {'name': name, 'job': name.lower()[:8], 'state': 'working', 'running': True, 'items': [],
                             'updated': '2026-12-10T09:00:00+13:00', **x}
    plain['agents'] = [row('HIGH-a'), row('merge-coordinator'), row('LOOP', loop=True)]
    stp.write_text(json.dumps(plain))
    since = lambda mins: time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - mins * 60))

    def expire(when, names=('HIGH-a', 'merge-coordinator')):
        st = json.loads(json.dumps(plain))
        for r in st['agents']:
            if r['name'] in names:
                r.update(state='stalled', running=False, why='login expired', login_since=when)
        st['login'] = {'expired': True, 'since': when, 'sessions': list(names), 'expires_at': None}
        stp.write_text(json.dumps(st))

    ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
    ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
    ctx.add_init_script(NOTIFY_STUB)
    ctx.route('https://api.github.com/**', fake_github(repo))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    notes = lambda: page.evaluate("JSON.parse(localStorage.getItem('test.notes') || '[]')")

    page.goto(base + '#/status')
    page.wait_for_selector('.agent')
    check(page, page.locator('#login').is_hidden() and page.title() == 'Agent Loop' and page.locator('.badge.login').count() == 0,
          f'Login: no block, no banner and a plain title ({page.title()!r})', failures)

    first = since(5)
    expire(first)
    page.reload()
    page.wait_for_selector('#login:not([hidden])')
    text = page.locator('#login').inner_text()
    check(page, '2 sessions stopped: the Claude login expired.' in text and page.locator('#login code').inner_text() == '/login'
          and 'HIGH-a, merge-coordinator' in text and 'since 5 min ago' in text,
          f'Login: the banner names the sessions, since when, and /login on its own ({text!r})', failures)
    check(page, page.title() == '(!) Agent Loop', f'Login: "(!) " before the title ({page.title()!r})', failures)
    check(page, page.locator('#login .notifyme').count() == 1 and notes() == []
          and page.evaluate("localStorage.getItem('test.perm')") is None,
          'Login: "Notify me" offered; nothing asked or shown on load', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-login-banner.png')
    page.locator('#login .notifyme').click()
    page.wait_for_selector('#login .notifyme', state='detached')
    check(page, notes() == [] and 'null' not in page.locator('#login').inner_text(),
          f'Login: allowing notifications does not notify the expiry already on screen ({page.locator("#login").inner_text()!r})', failures)

    # Every tab: Status says why those rows stopped, apart from blocked; the Hive tab has the banner too.
    page.goto(base + '#/status')
    page.wait_for_selector('.agent .badge.login')
    stopped = page.evaluate("[...document.querySelectorAll('.agent')].filter((a) => a.querySelector('.badge.login')).map((a) => a.querySelector('b').textContent)")
    why = page.locator('.agent', has=page.locator('.badge.login')).first.locator('.awhy.login').inner_text()
    check(page, sorted(stopped) == ['HIGH-a', 'merge-coordinator'] and why.startswith('Stopped 5 min ago:') and '/login' in why
          and page.locator('#login').is_visible(),
          f'Login: Status rows say "login expired" and what to do ({stopped}, {why!r})', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-login-status.png', full_page=True)
    page.goto(base + '#/hive')
    page.wait_for_selector('.gview .hive .hits [data-k="cluster"]')
    check(page, page.locator('#login').is_visible() and page.title() == '(!) Agent Loop', 'Login: the banner and title on the Hive tab', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-login-hive.png')
    names = page.evaluate("[...document.querySelectorAll('.gview .hive text')].map((t) => t.textContent)")
    page.locator(f'.gview .hive .hits g[data-k="cluster"][data-i="{names.index("HIGH-a")}"] rect').last.dispatch_event('click')
    page.wait_for_selector('.hinfo .hmood')
    mood, info = page.locator('.hinfo .hmood').first.inner_text(), page.locator('.hinfo').inner_text()
    check(page, mood == 'stopped: login expired' and 'Run /login' in info,
          f'Login: a stopped cluster\'s info says the login expired ({mood!r})', failures)
    if shots:
        page.locator('.hinfo').screenshot(path=f'{shots}/{label}-login-hive-info.png')

    # A new expiry (a later since) notifies once; reloads and refreshes of the same one do not.
    expire(since(1))
    page.goto(base + '#/list')
    page.locator('#refresh').click()
    page.wait_for_selector('#login >> text=since 1 min ago')
    page.reload()
    page.wait_for_selector('#login:not([hidden])')
    got = notes()
    check(page, len(got) == 1 and got[0]['title'] == 'Claude login expired' and '/login' in got[0]['body'] and got[0]['tag'] == 'loop-login',
          f'Login: one notification for the new expiry, none again on reload ({got})', failures)
    page.goto(base + '#/settings')
    page.wait_for_selector('.notifyset')
    check(page, page.locator('.notifyset').inner_text().count('On:') == 1, 'Login: Settings says notifications are on', failures)

    # The login works again: the store drops the block's sessions; a refresh takes the banner and the marker away.
    def fine(expires_in_days):
        ok = json.loads(json.dumps(plain))
        ok['login'] = {'expired': False, 'since': None, 'sessions': [],
                       'expires_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() + expires_in_days * 86400))}
        stp.write_text(json.dumps(ok))
        page.goto(base + '#/list')
        page.locator('#refresh').click()
    fine(30)
    page.wait_for_selector('#login', state='hidden')
    check(page, page.title() == 'Agent Loop' and len(notes()) == 1, 'Login: back to normal once it works again', failures)
    # Under three days before it runs out: the quieter renew banner, with /login, but no title marker or notification.
    fine(1.5)
    page.wait_for_selector('#login.soon:not([hidden])')
    text = page.locator('#login').inner_text()
    check(page, 'The Claude login expires in 2 days.' in text and page.locator('#login code').inner_text() == '/login'
          and page.title() == 'Agent Loop' and len(notes()) == 1,
          f'Login: under 3 days left, a quieter banner to renew; no (!) or notification ({text!r})', failures)
    if shots:
        page.screenshot(path=f'{shots}/{label}-login-soon.png')
    check(page, not errors, f'Login: no page errors {errors}', failures)
    ctx.close()


def run(loop_bin, graph, shots):
    failures = []
    with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as t:
        tmp = Path(t)
        srv = serve(APP)
        base = f'http://127.0.0.1:{srv.server_address[1]}/index.html'
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME if Path(CHROME).exists() else None)
            for label, vp in (('phone', {'width': 390, 'height': 844}), ('computer', {'width': 1280, 'height': 900})):
                print(f'--- {label}')
                (tmp / label).mkdir()
                repo = make_fixture(loop_bin, tmp / label, graph)
                tmp_l = tmp / label
                ctx = browser.new_context(viewport=vp, has_touch=label == 'phone')
                # try: init scripts also run in sandboxed frames (interactive blocks), which have no storage.
                ctx.add_init_script("try { localStorage.setItem('loop.token','test-token');localStorage.setItem('loop.repo','me/loop'); } catch (e) {}")
                ctx.route('https://api.github.com/**', fake_github(repo))
                page = ctx.new_page()
                errors = []
                page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
                page.on('pageerror', lambda e: errors.append(str(e)))
                narrow = lambda: page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')

                page.goto(base + '#/list')
                page.wait_for_selector('.card')
                # The check's own waits work on the app's page, also for a condition that becomes true only later.
                page.evaluate('setTimeout(() => { window.__late = true; }, 300)')
                wait_js(page, 'window.__late === true')
                check(page, page.evaluate('window.__late === true'), 'the check can wait for a condition that is not yet true, under the app\'s CSP', failures)
                tabs = page.locator('.tabs a').all_inner_texts()
                perm_label = 'Perm' if label == 'phone' else 'Permission'
                check(page, [t.rstrip('0123456789') for t in tabs[:1]] == [perm_label] and [t[:4] for t in tabs[1:]] == ['Ques', 'Revi']
                      and tabs[1].endswith('31') and page.locator('.meta a[data-meta="permission"]').count() == 0,
                      f'Agents tabs: {perm_label} left of Questions/Review (blocking count), not in the header {tabs}', failures)
                if shots:
                    page.locator('.tabs').screenshot(path=f'{shots}/{label}-agents-tabs.png')
                check(page, page.locator('.card .id').first.inner_text() == 'Q-0001', 'blocking question listed first', failures)
                page.locator('.switch button', has_text=re.compile(r'^Blocking')).click()
                page.wait_for_selector('.switch button.on >> text=Blocking')
                check(page, page.locator('.card').count() == 1, 'Blocking switch shows only blocking items', failures)
                page.locator('.switch button', has_text='All').click()
                page.wait_for_selector('.switch button.on >> text=All')
                check(page, narrow(), 'board: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-board.png', full_page=True)

                # Now / Later (T-0280): Later on a card moves it to the Later half; the ledger reads the label.
                halves = lambda: page.locator('.halves a').all_inner_texts()

                def wait_halves(want, timeout=10):
                    end = time.time() + timeout
                    while halves() != want and time.time() < end:
                        page.wait_for_timeout(200)
                    return halves()
                check(page, halves() == ['Now3', 'Sending0', 'Later0'] and page.locator('.halves a.on').inner_text() == 'Now3',
                      f'Now / Later row, Now open first {halves()}', failures)
                page.locator('.card', has_text='A low one').locator('.laterbtn').click()
                got = wait_halves(['Now2', 'Sending0', 'Later1'])
                lab = sorted((repo / 'labels/Q-0002').glob('*-later.json'))
                check(page, got == ['Now2', 'Sending0', 'Later1'] and lab and json.loads(lab[-1].read_text())['later'] is True,
                      f'Later on a card: label written, counts move {got}', failures)
                check(page, 'LATER A low one' in loop(loop_bin, repo, 'list'), 'loop list prints LATER', failures)
                # A blocking item set aside from its page: Later's red count says it still blocks.
                page.goto(base + '#/item/Q-0001')
                page.locator('.item-head .laterbtn', has_text='Later').click()
                page.wait_for_selector('.item-head .laterbtn.on >> text=Move to Now')
                check(page, page.locator('.item-head .navrow .back').inner_text() == '← Questions', 'its page goes back to the list it came from', failures)
                page.goto(base + '#/list/question/later')
                page.wait_for_selector('.halves a.on >> text=Later')
                check(page, halves() == ['Now1', 'Sending0', 'Later21'] and page.locator('.halves .nb').inner_text() == '1'
                      and page.locator('.card').count() == 2, f'Later tab: both items, red blocking count {halves()}', failures)
                check(page, narrow(), 'Later tab: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-later.png', full_page=True)
                    page.goto(base + '#/list/question')
                    page.wait_for_selector('.halves a.on >> text=Now')
                    page.screenshot(path=f'{shots}/{label}-now.png', full_page=True)
                    page.goto(base + '#/list/question/later')
                    page.wait_for_selector('.halves a.on >> text=Later')
                page.locator('.card', has_text='Which step size').locator('.laterbtn').click()
                got = wait_halves(['Now2', 'Sending0', 'Later1'])
                check(page, got == ['Now2', 'Sending0', 'Later1'] and page.locator('.card').count() == 1,
                      f'Move to Now takes it out of Later {got}', failures)
                page.locator('.card', has_text='A low one').locator('.laterbtn').click()      # back as it was
                check(page, wait_halves(['Now3', 'Sending0', 'Later0']) == ['Now3', 'Sending0', 'Later0'], 'Later tab empty again', failures)

                # T-0284: the item moves at once while the save is still on its way; a failed save moves it back.
                page.goto(base + '#/list/question')
                page.wait_for_selector('.halves a.on >> text=Now')
                fake, held = fake_github(repo), []
                page.route('**/contents/labels/**', lambda route: held.append(route))
                btn = page.locator('.card', has_text='A low one').locator('.laterbtn')
                style = lambda: btn.evaluate('(b) => { const s = getComputedStyle(b); return [s.cursor, s.backgroundColor, s.borderColor, s.color]; }')
                page.mouse.move(0, 0)
                rest = style()
                btn.hover()
                page.wait_for_timeout(250)                       # the colour transition
                hover = style()
                check(page, hover[0] == 'pointer' and hover[1:] != rest[1:], f'Later button: pointer, highlighted on hover {rest} -> {hover}', failures)
                page.mouse.move(0, 0)
                btn.focus()
                page.keyboard.press('Shift+Tab')
                page.keyboard.press('Tab')                       # keyboard focus (focus-visible)
                page.wait_for_timeout(250)
                check(page, style()[1:] == hover[1:], 'Later button: same highlight on keyboard focus', failures)
                btn.click()
                got = wait_halves(['Now2', 'Sending0', 'Later1'], timeout=1)
                check(page, got == ['Now2', 'Sending0', 'Later1'] and len(held) == 1 and len(list((repo / 'labels/Q-0002').glob('*.json'))) == 2,
                      f'Later moves the item before the save returns {got}', failures)
                fake(held.pop())
                check(page, len(list((repo / 'labels/Q-0002').glob('*-later.json'))) == 2, 'the held save then lands', failures)
                page.goto(base + '#/list/question/later')
                page.wait_for_selector('.halves a.on >> text=Later')
                page.locator('.card', has_text='A low one').locator('.laterbtn').click()
                got = wait_halves(['Now3', 'Sending0', 'Later0'], timeout=1)
                held.pop().fulfill(status=500, body='{}')
                back = wait_halves(['Now2', 'Sending0', 'Later1'])
                check(page, got == ['Now3', 'Sending0', 'Later0'] and back == ['Now2', 'Sending0', 'Later1'] and page.locator('.card', has_text='A low one').count() == 1
                      and 'Not saved: Q-0002 is back in Later' in page.locator('.notice').inner_text(),
                      f'a failed save moves it back and says so {got} -> {back}', failures)
                page.unroute('**/contents/labels/**')
                page.locator('.card', has_text='A low one').locator('.laterbtn').click()
                check(page, wait_halves(['Now3', 'Sending0', 'Later0']) == ['Now3', 'Sending0', 'Later0'], 'Later tab empty again after the retry', failures)

                # T-0288: the Later / Move to Now button sits at the bottom right of every card kind (a blocking question
                # whose long holds-up line wraps, a batch, a PR, work in progress), in Now and in Later.
                gaps = lambda: page.locator('.card').evaluate_all(
                    '(cs) => cs.map((c) => { const a = c.getBoundingClientRect(), b = c.querySelector(".laterbtn").getBoundingClientRect();'
                    ' return [c.querySelector(".id").textContent, Math.round(a.right - b.right), Math.round(a.bottom - b.bottom)]; })')

                def open_half(href):             # wait for that half's own row and cards, not the last view's
                    page.goto(base + href)
                    page.wait_for_selector(f'.halves a.on >> text={"Later" if href.endswith("/later") else "Now"}')
                    page.wait_for_selector('.card .laterbtn')

                def move_all(href):              # every card in this half to the other one, one tap each
                    open_half(href)
                    for _ in range(20):
                        n = page.locator('.card').count()
                        if not n:
                            break
                        page.locator('.card .laterbtn').first.click()
                        end = time.time() + 5
                        while page.locator('.card').count() == n and time.time() < end:
                            page.wait_for_timeout(50)

                for tab in ('question', 'review'):
                    for half in ('', '/later'):
                        open_half(f'#/list/{tab}{half}')
                        g = gaps()
                        check(page, len(g) >= 2 and len({(x[1], x[2]) for x in g}) == 1,
                              f'{tab}{half or " now"}: Later button at the same bottom-right spot on every card {g}', failures)
                        if not half:
                            move_all(f'#/list/{tab}')
                    move_all(f'#/list/{tab}/later')                 # back as it was

                # T-0289: drag one card onto another; a window asks what to do with the two and sends it to LOOP.
                open_half('#/list/question')
                center = lambda cid: (lambda b: (b['x'] + b['width'] / 2, b['y'] + b['height'] / 3))(
                    page.locator(f'.card[data-id="{cid}"]').bounding_box())
                pairs = lambda: sorted((repo / 'pairs').glob('*.json')) if (repo / 'pairs').exists() else []

                def mouse_drag(a, b, via=None):
                    (ax, ay), (bx, by) = center(a), center(b)
                    page.mouse.move(ax, ay)
                    page.mouse.down()
                    if via:                                        # out to another card first, then to b
                        vx, vy = center(via)
                        for k in range(1, 5):
                            page.mouse.move(ax + (vx - ax) * k / 4, ay + (vy - ay) * k / 4)
                        ax, ay = vx, vy
                    for k in range(1, 9):
                        page.mouse.move(ax + (bx - ax) * k / 8, ay + (by - ay) * k / 8)
                    lit = page.locator('.card.droptarget').get_attribute('data-id') if page.locator('.card.droptarget').count() else None
                    page.mouse.up()
                    return lit

                lit = mouse_drag('Q-0002', 'Q-0003')
                page.wait_for_selector('.pairmodal')
                box_text = page.locator('.pairbox').inner_text()
                check(page, lit == 'Q-0003' and 'Q-0002' in box_text and 'A low one' in box_text and 'Q-0003' in box_text
                      and 'Two set-up choices' in box_text and [t.split('\n')[0] for t in page.locator('.pairbox .choice-btn').all_inner_texts()]
                      == ['Investigate if they could be one review', 'Check consistency and update each'],
                      f'drag onto a card: target lit ({lit}), the window names both entries and offers the two choices', failures)
                check(page, narrow(), 'pair window: no sideways scroll', failures)
                if shots:
                    page.locator('.pairbox .choice-btn[data-choice="one"]').click()
                    page.locator('.pairbox textarea').fill('Same run: answer them together.')
                    page.screenshot(path=f'{shots}/{label}-pair.png')
                page.locator('.pairbox button', has_text='Cancel').click()
                check(page, page.locator('.pairmodal').count() == 0 and not pairs() and page.url.endswith('#/list/question'),
                      'Cancel closes the window and sends nothing', failures)
                mouse_drag('Q-0002', 'Q-0002', via='Q-0003')       # out and back onto itself: nothing, and it does not open
                page.wait_for_timeout(300)
                check(page, page.locator('.pairmodal').count() == 0 and page.url.endswith('#/list/question'),
                      'a drop on itself does nothing', failures)
                mouse_drag('Q-0002', 'Q-0003')
                page.locator('.pairbox .choice-btn[data-choice="consistency"]').click()
                page.locator('.pairbox textarea').fill('Same run: answer them together.')
                page.locator('.pairbox button.primary').click()
                page.wait_for_selector('.notice.ok')
                sent = json.loads(pairs()[-1].read_text()) if pairs() else {}
                check(page, page.locator('.pairmodal').count() == 0 and 'Sent to LOOP: Q-0002 + Q-0003' in page.locator('.notice.ok').inner_text()
                      and (sent.get('a'), sent.get('b'), sent.get('choice'), sent.get('text')) == ('Q-0002', 'Q-0003', 'consistency', 'Same run: answer them together.'),
                      f'Send writes the pair request and says so {sent}', failures)
                check(page, 'pair Q-0002+Q-0003' in loop(loop_bin, repo, 'pull'), 'loop pull picks the pair request up', failures)
                if label == 'phone':                               # a press held still, then a drag
                    (ax, ay), (bx, by) = center('Q-0001'), center('Q-0003')
                    touch = ('([kind, x, y]) => { const t = window.__tt || document.elementFromPoint(x, y); window.__tt = t;'
                             ' const p = new Touch({identifier: 1, target: t, clientX: x, clientY: y});'
                             ' const live = kind === "touchend" ? [] : [p];'
                             ' t.dispatchEvent(new TouchEvent(kind, {touches: live, targetTouches: live, changedTouches: [p], bubbles: true, cancelable: true}));'
                             ' if (kind === "touchend") window.__tt = null; }')
                    page.evaluate(touch, ['touchstart', ax, ay])
                    page.wait_for_timeout(700)
                    for k in range(1, 7):
                        page.evaluate(touch, ['touchmove', ax + (bx - ax) * k / 6, ay + (by - ay) * k / 6])
                    page.evaluate(touch, ['touchend', bx, by])
                    page.wait_for_selector('.pairmodal')
                    check(page, 'Q-0001' in page.locator('.pairbox').inner_text() and 'Q-0003' in page.locator('.pairbox').inner_text(),
                          'phone: press, hold and drag opens the window', failures)
                    page.locator('.pairbox button', has_text='Cancel').click()
                page.locator('.card[data-id="Q-0002"] .laterbtn').click()          # the Later button still works
                check(page, wait_halves(['Now2', 'Sending0', 'Later1']) == ['Now2', 'Sending0', 'Later1'], 'Later button still moves a card beside the drag', failures)
                page.locator('.card[data-id="Q-0003"]').wait_for()
                open_half('#/list/question/later')
                page.locator('.card[data-id="Q-0002"] .laterbtn').click()
                wait_halves(['Now3', 'Sending0', 'Later0'])

                page.goto(base + '#/item/Q-0001')
                page.wait_for_selector('.figure img[src^="blob:"]')
                wait_js(page, "document.querySelector('.figure img').naturalWidth > 0")
                check(page, page.locator('.katex').count() >= 2, 'maths rendered', failures)
                check(page, page.locator('table td').count() == 4, 'table rendered', failures)
                check(page, page.locator('.ln.hl').count() == 1, 'file excerpt with highlighted line', failures)
                check(page, 'the run' in page.locator('.holds').inner_text(), 'holds-up shown', failures)

                # More detail: text + image, Enter sends.
                box = page.locator('details.detail').last
                box.locator('input[type=file]').set_input_files(str(tmp_l / 'fig.png'))
                page.wait_for_selector('details.detail .thumb img')
                box.locator('textarea').fill(f'Show the errors ({label})')
                box.locator('textarea').press('Enter')
                page.wait_for_selector('.exchange .who.pending')
                reqs = sorted((repo / 'requests/Q-0001').glob('*.json'))
                imgs = sorted((repo / 'requests/Q-0001').glob('*.png'))
                check(page, reqs and json.loads(reqs[-1].read_text())['text'] == f'Show the errors ({label})',
                      'detail request written', failures)
                check(page, imgs and json.loads(reqs[-1].read_text())['images'] == [imgs[-1].name],
                      'detail request image written and named', failures)

                # The owning session adds detail; the page shows it in place.
                (tmp_l / 'resid.png').write_bytes(PNG)
                loop(loop_bin, repo, 'add-detail', 'Q-0001', '--request', reqs[-1].name,
                     '--text', f'Errors for {label} are below.', '--figure', str(tmp_l / 'resid.png'))
                page.evaluate('window.LoopApp.refresh()')
                page.wait_for_selector('.exchange .reply .figure img[src^="blob:"]')
                check(page, f'Errors for {label}' in page.locator('.exchange').last.inner_text(),
                      'added detail shown under the request', failures)

                # Answer: option + text.
                page.locator('.choice-btn', has_text='Large step').click()
                page.locator('.answer textarea').fill('Large, and note the error term.')
                page.locator('.answer button.primary').click()
                page.wait_for_selector('.given .choice')
                ans = sorted((repo / 'answers/Q-0001').glob('*.json'))
                a = json.loads(ans[-1].read_text()) if ans else {}
                check(page, a.get('choice') == 'Large step' and 'error term' in a.get('text', ''), 'answer written', failures)
                check(page, narrow(), 'question: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-question.png', full_page=True)

                page.goto(base + '#/item/R-0001')
                page.wait_for_selector('.pbox')
                if graph:
                    n = len(json.loads(Path(graph).read_text())['nodes'])
                    wait_js(page, f"document.querySelectorAll('.prov:not(.diagram) .pbox').length === {n}")
                    check(page, True, f'provenance graph: {n} boxes', failures)
                else:
                    check(page, page.locator('.prov:not(.diagram) .pbox').count() == 3, 'provenance steps', failures)
                    check(page, page.locator('.prov:not(.diagram) .pbox.set_by_hand').count() == 1, 'set-by-hand box marked', failures)
                check(page, page.locator('.pmeta code').count() >= 1, 'provenance names output/commit', failures)
                chk = page.locator('.stepsblock').first
                text = chk.inner_text().lower()                     # labels are drawn in capitals
                check(page, 'you should see' in text and 'done' in chk.locator('.stick').inner_text().lower()
                      and 'understand' not in text and '0 of 1 done' in text,
                      'check steps: do / you should see, Done tick', failures)
                chk.locator('.stick input').check()
                check(page, '1 of 1 done' in chk.inner_text(), 'check step ticked done', failures)
                q0 = page.locator('.qcard').first
                q0.locator('.opt').nth(1).click()
                check(page, 'reason 0' in q0.locator('.why').inner_text() and 'a.py:3' in q0.locator('.why').inner_text(),
                      'quiz reason and ref shown', failures)
                check(page, q0.locator('.opt.right').count() == 1 and q0.locator('.opt.wrong').count() == 1,
                      'quiz marks right and wrong', failures)
                page.locator('.qcard').nth(1).locator('.opt').nth(1).click()
                check(page, page.locator('.score').inner_text().startswith('Score: 1 / 2'), 'running score', failures)
                page.locator('.score button').click()
                check(page, page.locator('.score').inner_text().startswith('Score: 0 / 0'), 'start again', failures)
                check(page, page.locator('.qcard details.detail').count() == 4, 'a detail box per quiz question', failures)
                qd = page.locator('.qcard details.detail').nth(2)
                qd.locator('summary').click()
                qd.locator('textarea').fill('Why C?')
                qd.locator('textarea').press('Enter')
                page.wait_for_selector('.exchange')
                rq = [json.loads(f.read_text()) for f in (repo / 'requests/R-0001').glob('*.json')]
                check(page, any(r.get('quiz') == 2 and r['text'] == 'Why C?' for r in rq), 'quiz detail request names its question', failures)
                page.locator('.choice-btn', has_text='Needs changes').click()
                page.locator('.answer button.primary').click()
                page.wait_for_selector('.given .choice')
                check(page, page.locator('.checklist input').count() == 2, 'checklist', failures)
                check(page, narrow(), 'review: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-review.png', full_page=True)

                # Content offers the no-send choice first, labelled as not messaging the agent and saying it needs
                # Send review; the answer records "Understood (no send)", the value `loop` matches.
                cid = re.findall(r'C-\d{4}', loop(loop_bin, repo, 'post', 'review', 'Routine run done', '--from', 'LOW-x',
                                                  '--importance', 'low', '--link', 'https://example.org/run2'))[-1]
                page.goto(base + f'#/item/{cid}')
                page.locator('.answer .choice-btn[data-choice="Understood (no send)"]').wait_for()
                quiet = page.locator('.answer .choice-btn').first
                qt = quiet.inner_text()
                check(page, qt.startswith("Understood, don't message the agent") and 'no message' in qt
                      and 'Send review' in qt, f'content: the no-send choice first, with its detail {qt!r}', failures)
                # A detail request whose redraw fails: it was sent, so its box and draft are empty and it says Sent.
                fail = {'n': 0}
                def flaky(route):
                    if route.request.method == 'PUT' and '/contents/requests/' in route.request.url:
                        fail['n'] = 3
                    elif fail['n'] and route.request.method == 'GET':
                        fail['n'] -= 1
                        return route.fulfill(status=500, body='{"message": "server error"}')
                    route.fallback()
                page.route('https://api.github.com/**', flaky)
                det = page.locator('details.detail', has_text='More detail before you review')
                if det.get_attribute('open') is None:
                    det.locator('summary').click()
                det.locator('textarea').fill('Is each figure also in the slides?')
                det.locator('textarea').press('Enter')
                page.locator('details.detail .status', has_text=re.compile('Sent|Not sent')).first.wait_for()
                page.unroute('https://api.github.com/**', flaky)
                errors[:] = [x for x in errors if '500' not in x]
                st_ = page.eval_on_selector_all('details.detail .status', 'xs => xs.map(x => x.textContent)')
                drafts = page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('loop.draft.item.' + %r))" % cid)
                check(page, (repo / f'requests/{cid}').exists() and st_[0].startswith('Sent')
                      and page.eval_on_selector_all('textarea', 'xs => xs.every(x => !x.value)') and not drafts,
                      f'detail request sent though its redraw failed: Sent, box and draft empty {st_} {drafts}', failures)
                page.reload()
                page.locator('.answer .choice-btn[data-choice="Understood (no send)"]').wait_for()
                check(page, page.locator('.answer textarea').input_value() == '', 'the sent detail text is not in the comment box', failures)
                # Send review with nothing chosen and no comment says so, and sends nothing.
                page.locator('.answer button.primary').click()
                st_ = page.locator('.answer .composer .status:not(.quiet-warn)').inner_text()
                check(page, st_.startswith('Nothing sent') and not (repo / f'answers/{cid}').exists(),
                      f'content: Send with nothing chosen says so and sends nothing {st_!r}', failures)
                # "Understood (no send)" with text in the comment box warns that the text will be sent.
                quiet.click()
                st_ = page.locator('.answer .composer .status:not(.quiet-warn)').inner_text()
                check(page, 'Press Send review' in st_, f'content: a choice says to press Send review {st_!r}', failures)
                warn = page.locator('.answer .quiet-warn')
                check(page, warn.is_hidden(), 'no-send: no warning with an empty comment box', failures)
                page.locator('.answer textarea').fill('a comment')
                check(page, warn.is_visible() and 'will be sent' in warn.inner_text(), 'no-send: warning with text in the comment box', failures)
                if shots:
                    page.locator('.answer').screenshot(path=f'{shots}/{label}-no-send-warning.png')
                page.locator('.answer textarea').fill('')
                check(page, warn.is_hidden(), 'no-send: warning gone once the box is cleared', failures)
                # A redraw (here a reload) between the choice and Send keeps the choice (C-0076 was lost this way).
                page.reload()
                quiet.wait_for()
                check(page, 'on' in (quiet.get_attribute('class') or '').split(), 'content: the choice survives a redraw', failures)
                if shots:
                    page.locator('.answer').screenshot(path=f'{shots}/{label}-content-no-send.png')
                page.locator('.answer button.primary').click()
                page.wait_for_selector('.given .choice')
                qa = [json.loads(f.read_text()) for f in (repo / f'answers/{cid}').glob('*.json')]
                check(page, [a.get('choice') for a in qa] == ['Understood (no send)'], 'content: no-send choice saved', failures)

                # An interactive block: the file's scripts run in a sandboxed frame that cannot reach the app, its
                # storage or the network; the frame takes the app's theme and grows to the content.
                (tmp_l / 'live.html').write_text(INTERACTIVE_HTML)
                (tmp_l / 'live.json').write_text(json.dumps({'title': 'Live figure', 'page': 'content', 'blocks': [
                    {'type': 'interactive', 'src': 'live.html', 'aspect': 0.5, 'title': 'Drag it', 'caption': 'A live one'}]}))
                iid = re.findall(r'C-\d{4}', loop(loop_bin, repo, 'post', 'review', '--from', 'LOW-x', '--importance', 'low',
                                                  '--spec', str(tmp_l / 'live.json')))[-1]
                page.goto(base + f'#/item/{iid}')
                fr = page.locator('iframe.iframe-fig')
                fr.wait_for()
                inner = page.frame_locator('iframe.iframe-fig')
                inner.locator('#out[data-done]').wait_for()
                got = inner.locator('#out').inner_text()
                check(page, fr.get_attribute('sandbox') == 'allow-scripts', 'interactive: frame sandboxed to scripts only', failures)
                check(page, got == 'ran; parent blocked; storage blocked; network blocked',
                      f'interactive: its script runs, cannot reach the app, storage or network {got!r}', failures)
                theme = inner.locator('html').get_attribute('data-theme')
                check(page, theme in ('light', 'dark'), f'interactive: theme set on the frame {theme!r}', failures)
                wait_js(page, "document.querySelector('iframe.iframe-fig').getBoundingClientRect().height > 900")
                check(page, 'Drag it' in page.locator('.figure.interactive').inner_text()
                      and 'A live one' in page.locator('.figure.interactive figcaption').inner_text(), 'interactive: title and caption', failures)
                check(page, narrow(), 'interactive: no sideways scroll', failures)
                if shots:
                    page.locator('.figure.interactive').screenshot(path=f'{shots}/{label}-interactive.png')
                # Answered, so the later list checks see the content they expect; the blocked call's console errors are wanted.
                page.locator('.answer .choice-btn[data-choice="Understood (no send)"]').click()
                page.locator('.answer button.primary').click()
                page.wait_for_selector('.given .choice')
                errors[:] = [x for x in errors if 'Content Security Policy' not in x]

                # The review's diagram: three boxes with change marks, the removed one struck.
                page.goto(base + '#/item/R-0001')
                page.wait_for_selector('.diagram .pbox')
                check(page, page.locator('.diagram .pbox').count() == 3, 'diagram boxes', failures)
                check(page, page.locator('.diagram .pbox.removed.struck').count() == 1
                      and page.locator('.diagram .legend .mark').count() == 3, 'diagram change marks and legend', failures)
                check(page, 'old loader' in page.locator('.diagram .pbox').first.inner_text(), 'diagram lists edges to non-neighbours', failures)

                # A batch: one card per question, picks per question, a detail asked on question 2
                # answered inside its card, one send, then Next.
                page.goto(base + '#/item/Q-0003')
                page.wait_for_selector('.question .qtitle')
                cards = page.locator('.question')
                check(page, cards.count() == 2, 'batch: a card per question', failures)
                check(page, page.locator('.item-head .navrow a.next').count() == 1, 'Next in the header', failures)
                cards.nth(0).locator('.qnote').fill('coarse is fine for the test')
                cards.nth(1).locator('.choice-btn', has_text='explicit').click()
                check(page, page.locator('.question details.detail[open]').count() == 0, 'batch: detail boxes start closed', failures)
                cards.nth(1).locator('details.detail summary').click()
                cards.nth(1).locator('details.detail textarea').fill('Why is explicit cheaper here?')
                cards.nth(1).locator('details.detail textarea').press('Enter')
                page.wait_for_selector('.question >> nth=1 >> .exchange .who.pending')
                rq = [(f, json.loads(f.read_text())) for f in sorted((repo / 'requests/Q-0003').glob('*.json'))]
                check(page, rq and rq[-1][1].get('question') == 1, 'batch: detail request names its question', failures)
                loop(loop_bin, repo, 'add-detail', 'Q-0003', '--request', rq[-1][0].name, '--question', '1',
                     '--text', 'Explicit needs no Jacobian.')
                page.evaluate('window.LoopApp.refresh()')
                page.wait_for_selector('.question >> nth=1 >> .exchange .reply >> text=no Jacobian')
                check(page, cards.nth(0).locator('.exchange').count() == 0, 'batch: the reply sits under its own question', failures)
                check(page, cards.nth(1).locator('.choice-btn.on').count() == 1, 'batch: pick kept across the refresh', failures)
                page.locator('.answer button.primary').click()
                page.wait_for_selector('.after a')
                ans = [json.loads(f.read_text()) for f in sorted((repo / 'answers/Q-0003').glob('*.json'))]
                got = ans[-1]['answers'] if ans else []
                check(page, len(got) == 2 and got[0]['text'] == 'coarse is fine for the test' and got[0]['choice'] is None
                      and got[1]['choice'] == 'explicit', f'batch: one answer file with both answers {got}', failures)
                nxt = page.locator('.after a').get_attribute('href')
                page.locator('.after a').click()
                wait_js(page, f"location.hash === '{nxt}'")
                page.wait_for_selector('.item-head h2')
                check(page, nxt.startswith('#/item/') and nxt != '#/item/Q-0003', f'Next after sending goes to {nxt}', failures)
                check(page, narrow(), 'batch: no sideways scroll', failures)
                if shots:
                    page.goto(base + '#/item/Q-0003')
                    page.wait_for_selector('.question .qtitle')
                    page.screenshot(path=f'{shots}/{label}-batch.png', full_page=True)

                # LOOP takes the answers: fully answered items move to History; it opens on demand and
                # sends a revisit request about one item.
                loop(loop_bin, repo, 'pull')
                page.goto(base + '#/list')
                page.wait_for_selector('details.history')
                # The list draws from the cached tree first, then redraws once the background reload sees the pull.
                try:
                    page.locator('details.history > summary', has_text='Questions history (2)').wait_for(timeout=5000)
                except Exception:
                    pass
                check(page, 'Questions history (2)' in page.locator('details.history > summary').inner_text(),
                      f'answered questions move to the Questions history {page.locator("details.history > summary").inner_text()!r} {page.url.split("#")[-1]}', failures)
                check(page, page.locator('.tabs a').count() == 3, 'three tabs (Permission, Questions, Review), history below', failures)
                page.goto(base + '#/list/content')            # an old link lands on Review
                page.wait_for_selector('.switch button >> text=In progress')
                labels = page.locator('.switch button').all_inner_texts()
                check(page, [x.split(' (')[0] for x in labels] == ['Blocking', 'Soon blocking', 'In progress', 'Ready', 'PRs', 'Collab', 'All']
                      and page.locator('.tabs a.on').inner_text().startswith('Review'),
                      f'Review filters, and #/list/content opens Review {labels}', failures)
                page.locator('.switch button', has_text='In progress').click()
                page.wait_for_selector('.switch button.on >> text=In progress')
                check(page, page.locator('.card').count() == 1 and 'in progress' in page.locator('.card').inner_text(),
                      'In progress shows the in-progress entry', failures)
                page.locator('.switch button', has_text='Ready').click()
                page.wait_for_selector('.switch button.on >> text=Ready')
                check(page, page.locator('.card').count() == 0, 'Ready excludes it', failures)
                page.locator('.switch button', has_text='All').click()
                page.goto(base + '#/list/question')
                page.wait_for_selector('.switch button')
                page.goto(base + '#/list/pr')
                page.wait_for_selector('details.history > summary >> text=Review history')
                hist = page.locator('details.history > summary').inner_text()
                check(page, 'Review history (3)' in hist, f'Review history holds both content and PR entries {hist}', failures)
                page.goto(base + '#/list/question')
                page.wait_for_selector('details.history')
                page.locator('details.history > summary').click()
                page.locator('details.hentry', has_text='Q-0003').locator('summary').click()
                page.wait_for_selector('details.hentry[open] .hq')
                h = page.locator('details.hentry[open]').inner_text()
                check(page, 'Which solver?' in h and 'explicit' in h and 'coarse is fine' in h,
                      'history entry shows each question and its answer', failures)
                rv = page.locator('details.hentry[open] details.revisit')
                rv.locator('summary').click()
                rv.locator('textarea').fill('Was explicit right after all?')
                rv.locator('textarea').press('Enter')
                page.wait_for_selector('details.hentry[open] details.revisit .status >> text=Sent')
                rq = [json.loads(f.read_text()) for f in (repo / 'requests/Q-0003').glob('*.json')]
                check(page, any(r.get('kind') == 'revisit' and r['text'] == 'Was explicit right after all?' for r in rq),
                      'revisit request written for that item', failures)
                # Back from an item goes to the view it was opened from (its board tab, Status), not the default tab; an item
                # opened straight from a link goes back to its own board tab.
                def back():
                    page.wait_for_selector('.item-head .navrow a.back')
                    b = page.locator('.item-head .navrow a.back')
                    return b.inner_text(), b.get_attribute('href')
                page.goto(base + '#/list/review')
                page.locator('.cards .card').first.click()
                got = back()
                content_item = page.url
                page.locator('.item-head .navrow a.back').click()
                page.wait_for_selector('.tabs a.on')
                check(page, got == ('← Review', '#/list/review') and page.locator('.tabs a.on').inner_text().startswith('Review'),
                      f'Back from a Review entry returns to Review {got}', failures)
                # T-0292: the same Back (and Next) at the bottom of the page, after the answer box.
                page.goto(content_item)
                foot = page.locator('#main .footnav a.back')
                foot.wait_for()
                last = page.locator('#main > *').last.get_attribute('class')
                bottom = (foot.inner_text(), foot.get_attribute('href'))
                foot.click()
                page.wait_for_selector('.tabs a.on')
                check(page, bottom == got and 'footnav' in (last or '') and page.locator('.tabs a.on').inner_text().startswith('Review'),
                      f'Back at the bottom too, after the answer box, and it returns to Review {bottom} {last!r}', failures)
                page.goto(base + '#/status')
                page.locator('.agent', has_text='HIGH-session-a').locator('.alinks a', has_text='Q-0001').first.click()
                got = back()
                check(page, got == ('← Status', '#/status'), f'Back from an item opened on Status returns to Status {got}', failures)
                page.goto(content_item)
                page.reload()
                got = back()
                check(page, got == ('← Review', '#/list/review'), f'Back from an item opened by link goes to its own tab {got}', failures)
                # Tasks: the ledger's task list by agent in role order, each with its status chip, age and source; filters;
                # done ones collapsed at the foot.
                import datetime as _dtt
                ago = lambda h: (_dtt.datetime.now(_dtt.timezone.utc) - _dtt.timedelta(hours=h)).isoformat()
                T = lambda i, title, who, status, **kw: {'id': i, 'title': title, 'for': who, 'by': 'LOOP', 'source': None, 'status': status,
                                                        'waiting_on': None, 'created': ago(30), 'updated': ago(2), 'note': None, **kw}
                open_q = next(i['id'] for i in json.loads((repo / 'index.json').read_text())['items'] if i['section'] == 'question')
                content_id = next(i['id'] for i in json.loads((repo / 'index.json').read_text())['items'] if i['id'].startswith('C-'))
                (repo / 'state/tasks.json').write_text(json.dumps([
                    T('T-0001', 'Write the methods section', 'MED-y', 'todo'),
                    T('T-0002', 'Fix the parser', 'IMPLEMENT-app', 'doing', source='https://github.com/o/agent-loop-app/pull/36'),
                    T('T-0003', 'Run the fit', 'HIGH-paper', 'waiting', waiting_on='Q-0001', source='Q-0001'),
                    T('T-0004', 'Draft the figure', 'HIGH-paper', 'doing'),
                    T('T-0005', 'Old work', 'HIGH-paper', 'done', updated=ago(24), content=content_id),
                    T('T-0006', 'Ancient work', 'LOW-x', 'done', updated=ago(24 * 9)),
                    T('T-0007', 'Post the bundle', 'MED-y', 'waiting', waiting_on='T-0001'),
                    T('T-0008', 'Merge main in', 'MED-y', 'waiting', waiting_on='https://github.com/o/WebApp/pull/386'),
                    T('T-0009', 'Undraft', 'MED-y', 'waiting', waiting_on='CI on #388'),
                    T('T-0010', 'Merge CAM #89', 'HIGH-merge-coordinator', 'waiting', waiting_on='CI on #89', pr='https://github.com/o/CAM/pull/89'),
                    T('T-0011', 'Release', 'MED-y', 'waiting', waiting_on='T-0010'),
                    T('T-0012', 'Pick the mesh', 'HIGH-paper', 'waiting', waiting_on=open_q),
                    T('T-0013', 'Check the tables', 'MED-y', 'doing')]))
                # Each agent's tasks sit under its live state (status.json): working now, blocked, idle; a session with
                # no row (HIGH-merge-coordinator) is not tracked. HIGH-paper is an interactive (VS Code) session.
                st_saved = (repo / 'state/status.json').read_text()
                st = json.loads(st_saved)
                st['agents'] = [r for r in st['agents'] if r['name'] not in ('HIGH-paper', 'IMPLEMENT-app', 'MED-y')] + [
                    {**st['agents'][0], 'name': 'HIGH-paper', 'state': 'working', 'why': '', 'items': [], 'kind': 'interactive'},
                    {**st['agents'][0], 'name': 'IMPLEMENT-app', 'state': 'blocked', 'why': 'waiting on the owner', 'items': ['Q-0001']},
                    {**st['agents'][0], 'name': 'MED-y', 'state': 'stalled', 'why': 'idle: parked until asked', 'items': []}]
                (repo / 'state/status.json').write_text(json.dumps(st))
                page.goto(base + '#/tasks')
                page.reload()
                page.wait_for_selector('.tgroup')
                page.locator('.switch button', has_text='All').click()
                page.wait_for_selector('.switch button.on >> text=All')
                grp = page.locator('.tgroup').evaluate_all("(gs) => gs.map((g) => [g.dataset.agent, [...g.querySelectorAll('.trow')].map((r) => r.dataset.task + ' ' + r.querySelector('.tchip').textContent)])")
                check(page, page.locator('.meta a.on').inner_text() == 'Tasks' and grp == [
                    ['HIGH-paper', ['T-0004 doing', 'T-0003 waiting on Q-0001 (answered)', f'T-0012 waiting on {open_q}']],
                    ['IMPLEMENT-app', ['T-0002 doing']],
                    ['MED-y', ['T-0013 doing, agent idle', 'T-0007 waiting on T-0001 (MED-y)', 'T-0008 waiting on WebApp #386 (not reviewed)',
                               'T-0009 waiting on CI on #388', 'T-0011 waiting on T-0010 (merge CAM #89)', 'T-0001 queued']],
                    ['HIGH-merge-coordinator', ['T-0010 waiting on CI on #89']]],
                      f'Tasks: grouped by live state, then role order, doing first, todo as queued, with chips {grp}', failures)
                secs = page.locator('.tsection').all_inner_texts()
                states = page.locator('.tgroup').evaluate_all("(gs) => gs.map((g) => g.querySelector('.tstate').textContent)")
                check(page, secs == ['Working now 1', 'Blocked 1', 'Idle 1', 'Not tracked 1'] and states == [
                    'working now', 'blocked on Q-0001', 'idle: parked until asked', 'not tracked'],
                      f'Tasks: sections by live state, a session with no row not tracked, not idle {secs} {states}', failures)
                check(page, page.locator('.tgroup .tkind').count() == 1
                      and page.locator('.tgroup[data-agent="HIGH-paper"] .tkind').inner_text() == 'A VS Code / terminal session',
                      'Tasks: an interactive session says VS Code / terminal under its header', failures)
                # A task left doing while its agent is idle is flagged, and has a filter of its own, marked while it has any.
                stuck = page.locator('.switch button[data-filter="stuck"]')
                check(page, page.locator('.tchip.stuck').count() == 1 and stuck.inner_text() == 'Agent idle (1)'
                      and 'warn' in stuck.get_attribute('class'),
                      f'Tasks: "doing, agent idle" on T-0013 only, its filter counts 1 ({stuck.inner_text()!r})', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-tasks-all.png', full_page=True)
                stuck.click()
                page.wait_for_selector('.switch button.on[data-filter="stuck"]')
                check(page, [r.get_attribute('data-task') for r in page.locator('.tgroup .trow').all()] == ['T-0013'],
                      'Tasks: the Agent idle filter shows only doing tasks of idle agents', failures)
                page.locator('.switch button', has_text='All').click()
                page.wait_for_selector('.switch button.on >> text=All')
                row = page.locator('.trow[data-task="T-0002"]').inner_text()
                check(page, 'Fix the parser' in row and 'agent-loop-app #36' in row and 'updated 2 h ago' in row
                      and page.locator('.trow[data-task="T-0003"] .tchip a[href="#/item/Q-0001"]').count() == 1,
                      f'Tasks: a task shows its age and links its source and the item it waits on {row!r}', failures)
                # A task waiting on another task, a PR or free text never links to a loop item (which would 404).
                chips = {i: page.locator(f'.trow[data-task="{i}"] .tchip a').evaluate_all("(as) => as.map((a) => a.getAttribute('href'))")
                         for i in ('T-0007', 'T-0008', 'T-0009')}
                check(page, chips == {'T-0007': ['#/tasks'], 'T-0008': ['https://github.com/o/WebApp/pull/386'], 'T-0009': []},
                      f'Tasks: what a task waits on links to the task, the PR or nothing {chips}', failures)
                page.locator('.trow[data-task="T-0007"] .tchip a').click()
                check(page, page.url.endswith('#/tasks') and 'GitHub said 404' not in page.locator('#main').inner_text()
                      and page.locator('.trow[data-task="T-0001"]').is_visible(),
                      'Tasks: clicking the task another one waits on stays on the Tasks tab', failures)
                done = page.locator('details.tdone')
                check(page, done.count() == 1 and done.get_attribute('open') is None and 'Done in the last 7 days (1)' in done.inner_text(),
                      'Tasks: done ones collapsed, only the last 7 days', failures)
                link = page.locator(f'.trow[data-task="T-0005"] .tcontent a[href="#/item/{content_id}"]')
                check(page, link.count() == 1 and page.locator('.trow[data-task="T-0005"] .tcontent').text_content() == f' · content {content_id}',
                      f'Tasks: a done task links its content page ({content_id})', failures)
                page.locator('.switch button', has_text='Waiting on me').click()
                page.wait_for_selector('.switch button.on >> text=Waiting on me')
                check(page, [r.get_attribute('data-task') for r in page.locator('.tgroup .trow').all()] == ['T-0012'],
                      'Tasks: "Waiting on me" is only open, unanswered items (T-0003 waits on an answered one)', failures)
                check(page, narrow(), 'Tasks: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-tasks.png', full_page=True)
                page.locator('.switch button', has_text='All').click()
                # With nothing done in the last 7 days, the foot is empty (it once read "null").
                tasks_saved = (repo / 'state/tasks.json').read_text()
                (repo / 'state/tasks.json').write_text(json.dumps([x for x in json.loads(tasks_saved) if x['status'] != 'done']))
                page.reload()
                page.wait_for_selector('.tgroup')
                check(page, page.locator('details.tdone').count() == 0 and not page.locator('#main').inner_text().rstrip().endswith('null'),
                      'Tasks: nothing done lately leaves no "null" at the foot', failures)
                (repo / 'state/tasks.json').write_text(tasks_saved)
                (repo / 'state/status.json').write_text(st_saved)
                # The Manual tab was called Mine: old links redirect.
                meta = page.locator('.meta a').all_inner_texts()
                check(page, meta[:3] == ['Agents', 'Tasks', 'Manual'], f'header tabs Agents, Tasks and Manual {meta}', failures)
                page.goto(base + '#/mine/write')
                page.wait_for_url('**#/manual/write')
                page.wait_for_selector('.tabs a.on[href="#/manual/write"]')
                check(page, page.locator('.meta a.on').inner_text() == 'Manual', 'an old #/mine/write link opens Manual > Write', failures)
                # Manual: drop a paper under High, pick its Zotero collection, set a deadline, tick it done.
                import datetime as _dt
                page.goto(base + '#/manual/read')
                page.wait_for_selector('.mgroup.prio-high .dropzone')
                check(page, page.locator('.mgroup').count() == 3, 'Read: High / Medium / Low groups', failures)
                (tmp_l / 'A_paper_to_read.png').write_bytes(PNG)
                page.locator('.mgroup.prio-high input[type=file]').set_input_files(str(tmp_l / 'A_paper_to_read.png'))
                form = page.locator('.mgroup > .newentry')
                form.locator('.colsel').wait_for()
                check(page, form.locator(':scope > label > input[type=text]').count() == 0 and form.locator('.autotitle').count() == 1,
                      'Read: no title box for a paper (the loop titles it from its record)', failures)
                form.locator('input[type=search]').fill('opinf')
                check(page, form.locator('.colsel option:not([hidden])').count() == 1, 'collection filter', failures)
                # a new collection from the form: requested, then selected once the loop has made it
                nc = form.locator('details.newcol')
                form.locator('.colsel').select_option('BBBB2222')
                nc.locator('summary').click()
                check(page, nc.locator('select').input_value() == 'BBBB2222', '"Inside" defaults to the chosen collection', failures)
                nc.locator('input[type=text]').fill('Beat maps')
                nc.locator('select').select_option('AAAA1111')
                nc.locator('button.primary').click()
                nc.locator('.status >> text=/will be made in Zotero within about a minute/').wait_for()
                reqs = [json.loads(f.read_text()) for f in (repo / 'zotero_requests').glob('*.json')]
                check(page, reqs and reqs[0] == {'name': 'Beat maps', 'parent_key': 'AAAA1111', 'parent_name': 'ROM'},
                      f'new collection requested {reqs}', failures)
                cols = json.loads((repo / 'state/zotero_collections.json').read_text())
                cols['collections'].append({'key': 'NEWC0001', 'id': None, 'name': 'ROM / Beat maps', 'pending': True})
                (repo / 'state/zotero_collections.json').write_text(json.dumps(cols))
                nc.locator('.status >> text=/^Made "ROM \\/ Beat maps" in Zotero/').wait_for(timeout=15000)
                check(page, form.locator('.colsel').input_value() == 'NEWC0001', 'new collection selected', failures)
                form.locator('.colsel').select_option('BBBB2222')
                form.locator(':scope > .row button.primary').click()
                page.wait_for_selector('.mrow >> text=A paper to read')
                ents = [json.loads(f.read_text()) for f in (repo / 'personal').glob('read-*/entry.json')]
                check(page, ents and ents[0]['priority'] == 'high' and ents[0]['zotero']['collection_id'] == 2
                      and ents[0]['title'] == 'A paper to read'
                      and ents[0]['files'] == ['A_paper_to_read.png'] and (repo / 'personal' / ents[0]['id'] / 'A_paper_to_read.png').exists(),
                      f'Read entry written with its file and collection {ents[:1]}', failures)
                check(page, 'to Zotero: ROM / OpInf' in page.locator('.mrow').first.inner_text(), 'Zotero badge', failures)
                soon = (_dt.date.today() + _dt.timedelta(days=2)).isoformat()
                page.locator('.mrow .due').first.click()
                page.locator('.mrow .datein').fill(soon)
                page.locator('.mrow .datein').dispatch_event('change')
                page.wait_for_selector('.mrow .due.soon')
                check(page, json.loads((repo / 'personal' / ents[0]['id'] / 'entry.json').read_text())['deadline'] == soon,
                      'deadline saved', failures)
                # a paper's Notes save as you type; its Summary shows what paper_summary attached
                row = page.locator('.mrow', has_text='A paper to read')
                row.locator('details.pextra', has_text='Notes').locator('summary').click()
                row.locator('textarea.pnotes').fill('uses a return map\nerror grows like k eta')
                page.wait_for_selector('.mrow .status >> text=/^Saved;/')
                check(page, (repo / 'personal' / ents[0]['id'] / 'notes.md').read_text() == 'uses a return map\nerror grows like k eta',
                      'paper notes saved', failures)
                (tmp_l / 'sum.json').write_text(json.dumps({'blocks': [{'type': 'callout', 'tone': 'note', 'md': 'It builds a beat map.'}]}))
                loop(loop_bin, repo, 'summary', ents[0]['id'], '--spec', str(tmp_l / 'sum.json'))
                page.goto(base + '#/manual/write')
                page.goto(base + '#/manual/read')
                page.wait_for_selector('.mrow details.pextra >> text=Summary')
                row = page.locator('.mrow', has_text='A paper to read')
                row.locator('details.pextra', has_text='Summary').locator('summary').click()
                page.wait_for_selector('.mrow .pextra aside.callout')
                check(page, 'It builds a beat map.' in row.inner_text(), 'paper summary shown', failures)
                page.goto(base + '#/manual/write')
                page.wait_for_selector('.newentry input[type=url]')
                page.locator('.mine > .newentry input[type=text]').fill('Paper 1 draft')
                page.locator('.mine > .newentry input[type=url]').fill('https://www.overleaf.com/project/abc')
                page.locator('.mine > .newentry button.primary').click()
                page.wait_for_selector('.mrow a[href="https://www.overleaf.com/project/abc"]')
                check(page, True, 'Write: Overleaf link added', failures)
                page.goto(base + '#/manual/student')
                page.wait_for_selector('.switch button >> text=Ben')
                page.locator('.switch button', has_text='Ben').click()
                page.wait_for_selector('.switch button.on >> text=Ben')
                wait_js(page, "document.querySelectorAll('.mgroup').length === 1")
                page.locator('.mgroup details.addlink summary').click()
                page.locator('.mgroup details.addlink input[type=url]').fill('https://www.overleaf.com/project/thesis')
                page.locator('.mgroup details.addlink button.primary').click()
                page.wait_for_selector('.mrow a[href="https://www.overleaf.com/project/thesis"]')
                lk = [json.loads(f.read_text()) for f in (repo / 'personal').glob('student-*/entry.json')]
                check(page, lk and lk[0]['student'] == 'Ben' and lk[0]['link'].endswith('/thesis'), 'Students: a link for Ben', failures)
                page.locator('.mgroup input[type=file]').set_input_files(str(tmp_l / 'fig.png'))
                page.locator('.mgroup > .newentry button.primary').click()
                page.locator('.mrow').nth(1).wait_for()
                st = [json.loads(f.read_text()) for f in sorted((repo / 'personal').glob('student-*/entry.json'))]
                st = [x for x in st if x.get('files')]
                check(page, st and st[0]['student'] == 'Ben', 'Students: file filed under Ben', failures)
                page.locator('.mrow', has_text='fig').locator('input[type=checkbox]').check()
                page.wait_for_selector('details.history >> text=Done (1)')
                check(page, json.loads((repo / 'personal' / st[0]['id'] / 'entry.json').read_text())['done'], 'ticked done', failures)
                check(page, narrow(), 'Manual: no sideways scroll', failures)
                if shots:
                    page.goto(base + '#/manual/read')
                    page.wait_for_selector('.mrow')
                    page.screenshot(path=f'{shots}/{label}-mine.png', full_page=True)

                # Read: ticking done without a note asks for one; with a note it ticks and dates the tick.
                rj = lambda i: json.loads((repo / 'personal' / i / 'entry.json').read_text())
                def seed(eid, **kw):
                    (repo / 'personal' / eid).mkdir(parents=True, exist_ok=True)
                    e = {'id': eid, 'kind': 'read', 'priority': 'low', 'deadline': None, 'done': False,
                         'created': '2026-01-01T00:00:00Z', 'files': [], **kw}
                    (repo / 'personal' / eid / 'entry.json').write_text(json.dumps(e))
                seed('read-nonote', title='Unnoted paper', zotero={'name': 'ROM / OpInf'})
                # A saved paper: its key title as the heading, "journal · full title" below it in smaller text.
                seed('read-key', title='Smith2026Hopfit', title_from='record', key_title='Smith2026Hopfit', journal='J Clin Monit Comput',
                     full_title='HOPFIT: A neuro-cardiovascular monitoring framework')
                seed('read-typed', title='My own title', key_title='Smith2025Atlas', journal='Physiol Rep', full_title='An atlas')
                seed('read-norec', title='2011.03959v1', files=['2011.03959v1.pdf'], title_warning='no bibliographic record: title from file name')
                page.goto(base + '#/manual/read')
                page.reload()
                krow = page.locator('.mrow', has_text='Smith2026Hopfit')
                krow.wait_for()
                sub = krow.locator('.msub')
                small = page.evaluate("(r) => [parseFloat(getComputedStyle(r.querySelector('.mtitle')).fontSize), parseFloat(getComputedStyle(r.querySelector('.msub')).fontSize)]",
                                      krow.element_handle())
                check(page, krow.locator('.mtitle').inner_text() == 'Smith2026Hopfit'
                      and sub.inner_text() == 'J Clin Monit Comput · HOPFIT: A neuro-cardiovascular monitoring framework' and small[1] < small[0],
                      f'Read: key title as the heading, "journal · full title" below in smaller text {small}', failures)
                trow = page.locator('.mrow', has_text='My own title')
                check(page, trow.locator('.mtitle').inner_text() == 'My own title' and trow.locator('.msub').inner_text() == 'Physiol Rep · An atlas',
                      'Read: a typed title stays the heading', failures)
                check(page, page.locator('.mrow', has_text='Unnoted paper').locator('.msub').count() == 0, 'Read: no subtitle without a record', failures)
                wrow = page.locator('.mrow', has_text='2011.03959v1')
                check(page, wrow.locator('.mwarn').inner_text() == '⚠ no bibliographic record: title from file name'
                      and page.locator('.mrow', has_text='Smith2026Hopfit').locator('.mwarn').count() == 0,
                      'Read: a paper with no bibliographic record shows the warning', failures)
                if shots:
                    krow.screenshot(path=f'{shots}/{label}-read-key-title.png')

                # Add to paper lib: a paper saved to Zotero (item key known) gets a picker of the _work paper libraries,
                # its current ones ticked; saving writes one zotero_requests file; the loop's result updates the chips.
                cols_f = repo / 'state/zotero_collections.json'
                cols_f.write_text(json.dumps({'collections': json.loads(cols_f.read_text())['collections'] + [
                    {'key': 'WORK0000', 'id': None, 'name': '_work'}, {'key': 'WPAP0000', 'id': None, 'name': '_work / papers'},
                    {'key': 'WORKA000', 'id': None, 'name': '_work / papers / paper_a'},
                    {'key': 'WORKJ000', 'id': None, 'name': '_work / my_papers / journal'},
                    {'key': 'GRANT000', 'id': None, 'name': '_work / grants / amrf'}]}))
                seed('read-lib', title='Lib paper', zotero={'collection': 'BBBB2222', 'name': 'ROM / OpInf'})
                (repo / 'personal/read-lib/zotero.json').write_text(json.dumps({'status': 'saved', 'key': 'ITEM0001', 'work': ['WORKA000']}))
                seed('read-desk', title='Desktop paper', zotero={'collection': 'BBBB2222', 'name': 'ROM / OpInf'})
                (repo / 'personal/read-desk/zotero.json').write_text(json.dumps({'status': 'saved', 'via': 'desktop'}))
                page.reload()
                lrow = page.locator('.mrow', has_text='Lib paper')
                lrow.locator('.plibbtn').wait_for()
                check(page, lrow.locator('.badge.plib').all_inner_texts() == ['papers/paper_a'], 'Paper lib: chip for the library it is in', failures)
                check(page, page.locator('.mrow', has_text='Desktop paper').locator('.plibbtn').count() == 0,
                      'Paper lib: no button without a Zotero item key', failures)
                lrow.locator('.plibbtn').click()
                opts = lrow.locator('.plibopt')
                check(page, opts.all_inner_texts() == ['my_papers / journal', 'papers / paper_a']
                      and [o.locator('input').is_checked() for o in opts.all()] == [False, True],
                      f'Paper lib: picker lists papers and my_papers libraries, current one ticked {opts.all_inner_texts()}', failures)
                opts.nth(0).locator('input').check()
                opts.nth(1).locator('input').uncheck()
                lrow.locator('.plibpick input[type=text]').fill('Paper Three!')
                lrow.locator('.plibpick button', has_text='New paper lib').click()
                lrow.locator('.plibopt.new', has_text='papers / paper_three (new)').wait_for()
                check(page, narrow(), 'Paper lib: picker has no sideways scroll', failures)
                if shots:
                    lrow.screenshot(path=f'{shots}/{label}-paper-lib-picker.png')
                lrow.locator('.plibpick button.primary').click()
                lrow.locator('.plibpick .status', has_text='within about a minute').wait_for()
                reqs = [(f, json.loads(f.read_text())) for f in (repo / 'zotero_requests').glob('*.json')] if (repo / 'zotero_requests').exists() else []
                reqs = [(f, r) for f, r in reqs if r.get('kind') == 'work']
                check(page, [r for _, r in reqs] == [{'kind': 'work', 'entry': 'read-lib', 'add': ['WORKJ000'], 'remove': ['WORKA000'], 'new': ['paper_three']}],
                      f'Paper lib: one request: add, remove, new (lower_snake_case) {[r for _, r in reqs]}', failures)
                if reqs:
                    reqs[0][0].with_suffix('.result.json').write_text(json.dumps({'status': 'done', 'entry': 'read-lib', 'work': ['WORKJ000', 'NEWC0001']}))
                    (repo / 'personal/read-lib/zotero.json').write_text(json.dumps({'status': 'saved', 'key': 'ITEM0001', 'work': ['WORKJ000', 'NEWC0001']}))
                    cols_f.write_text(json.dumps({'collections': json.loads(cols_f.read_text())['collections'] + [
                        {'key': 'NEWC0001', 'id': None, 'name': '_work / papers / paper_three', 'pending': True}]}))
                    page.locator('.mrow', has_text='Lib paper').locator('.badge.plib', has_text='paper_three').wait_for(timeout=15000)
                    chips = page.locator('.mrow', has_text='Lib paper').locator('.badge.plib').all_inner_texts()
                    check(page, chips == ['my_papers/journal', 'papers/paper_three'], f'Paper lib: chips follow the loop result {chips}', failures)
                row = page.locator('.mrow', has_text='Unnoted paper')
                row.locator('.mcheck input').click()       # the app un-ticks it and asks for a note
                row.locator('.status.ask-note').wait_for()
                check(page, not rj('read-nonote')['done'] and not row.locator('.mcheck input').is_checked()
                      and row.locator('details.pextra', has_text='Notes').get_attribute('open') is not None,
                      'Read: ticking without a note opens Notes and does not tick', failures)
                row.locator('textarea.pnotes').fill('a note')
                page.wait_for_selector('.mrow .status >> text=/^Saved;/')
                row.locator('.mcheck input').check()
                page.wait_for_selector('details.history .mrow >> text=Unnoted paper', state='attached')
                check(page, rj('read-nonote')['done'] and rj('read-nonote').get('done_at'), 'Read: ticked with a note, done_at set', failures)

                # Write: draft v1 -> v2, submitted, DOI (normalised), citations shown, published moves it to Done.
                wid = [json.loads(f.read_text()) for f in (repo / 'personal').glob('write-*/entry.json')][0]['id']
                page.goto(base + '#/manual/write')
                row = page.locator('.mrow', has_text='Paper 1 draft')
                check(page, row.locator('.mcheck').count() == 0, 'Write: no single done tick', failures)
                row.locator('.wstate', has_text='Draft').locator('input').check()
                page.wait_for_selector('.mrow .wver >> text=v1')
                page.locator('.mrow', has_text='Paper 1 draft').locator('.wup').click()
                page.wait_for_selector('.mrow .wver >> text=v2')
                page.locator('.mrow', has_text='Paper 1 draft').locator('.wstate', has_text='Submitted').locator('input').check()
                page.locator('.mrow', has_text='Paper 1 draft').locator('.wstate', has_text='Submitted').locator('input:checked').wait_for()
                doi = '10.1016/j.cmpb.2026.109528'
                (repo / 'state' / 'citations.json').write_text(json.dumps({'dois': {doi: {'count': 12, 'status': 'ok'}}}))
                d = page.locator('.mrow', has_text='Paper 1 draft').locator('.wdoi')
                d.fill('https://doi.org/' + doi)
                d.dispatch_event('change')
                page.wait_for_selector('.mrow .badge >> text=12 citations')
                w = rj(wid)
                check(page, w['draft'] == 2 and w['submitted'] and w.get('submitted_at') and w['doi'] == doi and not w['done'],
                      f'Write: draft v2, submitted, DOI saved {w}', failures)
                page.locator('.mrow', has_text='Paper 1 draft').locator('.wstate', has_text='Published').locator('input').check()
                page.wait_for_selector('details.history >> text=Done (1)')
                w = rj(wid)
                check(page, w['published'] and w.get('published_at') and w['done'] and w.get('done_at'), 'Write: published is done', failures)

                # Delete (requests 6, 7): a confirm step (Cancel goes back), then delete_requests/<id>.json; the entry leaves
                # the lists at once and shows under Deleting (with the loop's reason while it waits) until the loop removes it.
                page.goto(base + '#/manual/read')
                drow = page.locator('.mrow', has_text='Desktop paper')
                drow.locator('.mdelbtn').click()
                ask = drow.locator('.mdelask')
                check(page, "Zotero's trash" in ask.inner_text() and not (repo / 'delete_requests/read-desk.json').exists(),
                      f'Delete: a paper in Zotero asks first, naming the trash: {ask.inner_text()!r}', failures)
                if shots:
                    drow.screenshot(path=f'{shots}/{label}-delete-confirm.png')
                ask.locator('button', has_text='Cancel').click()
                check(page, drow.locator('.mdelbtn').count() == 1 and drow.locator('.mdelask').count() == 0, 'Delete: Cancel goes back', failures)
                drow.locator('.mdelbtn').click()
                drow.locator('.mdelyes').click()
                page.locator('.mdeleting .mrow', has_text='Desktop paper').wait_for()
                req = json.loads((repo / 'delete_requests/read-desk.json').read_text())
                check(page, req['entry'] == 'read-desk' and req['kind'] == 'read'
                      and page.locator('.mgroup .mrow', has_text='Desktop paper').count() == 0,
                      f'Delete: request written, the paper leaves the list {req}', failures)
                (repo / 'delete_requests/read-desk.waiting').write_text(json.dumps({'status': 'waiting', 'why': 'Zotero unreachable'}))
                page.reload()
                page.locator('.mdeleting .status', has_text='Waiting: Zotero unreachable').wait_for()
                if shots:
                    page.locator('.mdeleting').screenshot(path=f'{shots}/{label}-deleting.png')
                shutil.rmtree(repo / 'personal/read-desk')                 # what `loop delete` does
                shutil.rmtree(repo / 'delete_requests')
                page.reload()
                page.locator('.mrow', has_text='Lib paper').wait_for()
                check(page, page.locator('.mdeleting').count() == 0 and page.locator('.mrow', has_text='Desktop paper').count() == 0,
                      'Delete: gone once the loop removed it', failures)
                seed('write-old', kind='write', title='Old essay', submitted=True)
                page.goto(base + '#/manual/write')
                orow = page.locator('.mrow', has_text='Old essay')
                orow.locator('.mdelbtn').click()
                check(page, 'animal leaves the tree' in orow.locator('.mdelask').inner_text(), 'Delete: a submitted Write entry says its animal leaves', failures)
                orow.locator('.mdelyes').click()
                page.locator('.mdeleting .mrow', has_text='Old essay').wait_for()
                check(page, json.loads((repo / 'delete_requests/write-old.json').read_text())['kind'] == 'write',
                      'Delete: a Write entry is deleted the same way', failures)
                shutil.rmtree(repo / 'personal/write-old')
                shutil.rmtree(repo / 'delete_requests')

                # A young tree (one paper so far, Q-0036): a few centimetres tall on the meadow. The default view shows
                # a marker with its height over the trunk's foot; tapping it zooms onto the tree, its wood seen up close.
                page.goto(base + '#/hive')
                page.reload()
                page.wait_for_selector('.gview .sprout text')
                mk = page.locator('.gview .sprout text').text_content()
                check(page, re.fullmatch(r'tree: \d+ cm ↓', mk) is not None and 'cm' in page.locator('.ghead').inner_text(),
                      f'Young tree: a marker with its height in cm {mk!r}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-young-tree.png')
                # Zoomed onto the whole tree: the tree's drawing (wood, height scale, animal) inside the view and filling it
                # across or up, as far as it can be zoomed without cutting part of it off. Measured as a share of the view, since
                # a phone's narrow view fits the drawing's width and a computer's its height. The frame's margins leave it ~80% of the
                # view; before the tap it fills ~2%.
                fill = """() => { const v = document.querySelector('.gview').getBoundingClientRect();
                    const t = document.querySelector('.gview .tree').getBoundingClientRect();
                    const r = [...document.querySelectorAll('.gview .tree .hits [data-k="seg"]')].map((n) => n.getBoundingClientRect());
                    return { across: (t.right - t.left) / v.width, up: (t.bottom - t.top) / v.height, wood: r.length > 0,
                      inside: [t, ...r].every((b) => b.left >= v.left - 1 && b.right <= v.right + 1 && b.top >= v.top - 1 && b.bottom <= v.bottom + 1) }; }"""
                before = page.evaluate(fill)
                page.locator('.gview .hits [data-k="sprout"]').dispatch_event('click')
                vy = [float(x) for x in page.locator('.gview svg').first.get_attribute('viewBox').split()]
                wood = page.evaluate(fill)
                check(page, not page.locator('.gview .sprout text').is_visible(), 'Young tree: zoomed in, the marker is hidden', failures)
                check(page, max(before['across'], before['up']) < 0.2 and vy[2] < 12 and wood['wood'] and wood['inside']
                      and max(wood['across'], wood['up']) >= 0.6,
                      f'Young tree: tapping the marker zooms onto the whole tree {vy} {before} {wood}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-young-tree-zoom.png')
                page.locator('.gzoom button', has_text='Reset').click()
                page.goto(base + '#/list')
                # Tree: papers read on past days in two collections, one met deadline (a leaf), the animal.
                import datetime as _dt2
                for k, (name, days) in enumerate([('ROM / OpInf', 3), ('ROM / OpInf', 2), ('ROM / Beat maps', 2),
                                                  ('Physiology', 1), ('ROM', 1), (None, 0)]):
                    at = (_dt2.datetime.now() - _dt2.timedelta(days=days)).replace(hour=10).astimezone().isoformat()
                    dl = (_dt2.date.today() - _dt2.timedelta(days=days - 1)).isoformat() if k == 0 else None
                    seed(f'read-tree{k}', title=f'Tree paper {k}', done=True, done_at=at, deadline=dl,
                         **({'zotero': {'name': name}} if name else {}))
                # Deadline birds: one open (a gull flying in), one passed ten days ago and not done (a crow on the tree).
                seed('bird-soon', kind='other', title='Grant report', deadline=(_dt2.date.today() + _dt2.timedelta(days=5)).isoformat())
                seed('bird-late', kind='other', title='Referee report', deadline=(_dt2.date.today() - _dt2.timedelta(days=10)).isoformat())
                page.goto(base + '#/hive')
                # The tree draws from the cached repo tree first, then redraws once the background reload sees the
                # papers seeded above: wait for a seeded paper's segment, so the tap lands on the final drawing.
                page.wait_for_selector('.gview svg .hits [data-k="seg"][data-i="read-tree2"]', state='attached')
                check(page, page.locator('.meta a.on').inner_text() == 'Hive', 'Hive tab in the header', failures)
                head = page.locator('.ghead').inner_text()
                check(page, 'seedling' in head and 'papers' in head and 'days in a row' in head, f'Tree: stage, streak and counts {head!r}', failures)
                page.locator('.hits [data-k="seg"][data-i="read-tree2"]:not([data-b="trunk"])').first.dispatch_event('click')
                info = page.locator('.ginfo').inner_text()
                check(page, 'Tree paper 2' in info and 'ROM / Beat maps' in info and '1.2x' in info,
                      f'Tree: tapping a branch segment shows its paper and collection {info!r}', failures)
                check(page, page.locator('.hits .on').count() >= 1 and page.locator('.hits .on[data-b="trunk"]').count() == 0,
                      'Tree: the tapped paper lights up on its branches', failures)
                # The trunk (a paper's rise, or the paper in no collection) shows the topics read, not one paper.
                page.locator('.hits [data-k="seg"][data-i="read-tree2"][data-b="trunk"]').first.dispatch_event('click')
                info = page.locator('.ginfo').inner_text()
                topics = page.locator('.ginfo .gtopics li').all_inner_texts()
                check(page, 'what you have read' in info and 'Tree paper' not in info and len(topics) == 3
                      and topics[0].startswith('ROM 5 (71%)') and 'OpInf 3 · Beat maps 1' in topics[0]
                      and topics[1].startswith('Physiology 1') and topics[2].startswith('No collection 1'),
                      f'Tree: tapping the trunk shows the topics read {topics!r}', failures)
                check(page, page.locator('.hits .on').count() == page.locator('.hits [data-b="trunk"]').count(),
                      'Tree: the whole trunk lights up', failures)
                if shots:
                    page.locator('.ginfo').screenshot(path=f'{shots}/{label}-trunk-topics.png')
                page.locator(f'.hits [data-k="creature"][data-i="{wid}"]').dispatch_event('click')
                info = page.locator('.ginfo').inner_text()
                check(page, 'Paper 1 draft' in info and '12 citations' in info, f'Tree: tapping the animal shows its paper {info!r}', failures)
                log = page.locator('.glog').inner_text()
                check(page, 'Tree paper 0' in log and 'a leaf' in log and 'arrived' in log, 'Tree: growth log', failures)
                birds = page.evaluate("""() => ({
                  gull: !!document.querySelector('.gview .birds .bird[data-i="bird-soon"] line[stroke-dasharray]'),
                  above: (() => { const l = document.querySelector('.gview .birds .bird[data-i="bird-soon"] line');
                    return !!l && +l.getAttribute('y1') < +l.getAttribute('y2'); })(),
                  crowFlies: !!document.querySelector('.gview .birds .bird[data-i="bird-late"]'),
                  crow: !!document.querySelector('.gview .tree .hits [data-k="bird"][data-i="bird-late"]'),
                  legend: [...document.querySelectorAll('.hlegend span')].some((x) => x.textContent.startsWith('Birds')) })""")
                check(page, birds == {'gull': True, 'above': True, 'crowFlies': False, 'crow': True, 'legend': True},
                      f'Birds: an open deadline flies down to its crown node along a dashed line, a passed one perches on the tree {birds}', failures)
                page.locator('.gview .hits [data-k="bird"][data-i="bird-soon"]').dispatch_event('click')
                info = page.locator('.ginfo').inner_text()
                check(page, 'Grant report' in info and 'in 5 d' in info and 'flying in' in info, f'Birds: tapping a bird shows its deadline {info!r}', failures)
                page.locator('.gview .tree .hits [data-k="bird"][data-i="bird-late"]').dispatch_event('click')
                info = page.locator('.ginfo').inner_text()
                check(page, 'Referee report' in info and '10 d overdue' in info and 'crow' in info, f'Birds: tapping the crow shows the passed deadline {info!r}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-birds.png')
                # Real pointers on the young tree in the default view (the owner's 1.9 m tree is ~4 px a paper on a phone): a tap (phone)
                # or a hover (computer) on each paper's own spot on a branch selects it, on the trunk selects the trunk, and a
                # point a finger's width off the tree still picks the tree, not the hive or nothing.
                page.locator('.gzoom button', has_text='Reset').click()
                segw = lambda: page.evaluate("""() => Math.max(...[...document.querySelectorAll('.gview .tree .hits [data-k="seg"]')]
                    .map((n) => n.getBoundingClientRect().width))""")
                page.evaluate("document.querySelectorAll('.gview .tree .hits [data-k=creature], .gview .tree .hits [data-k=bird]').forEach((n) => n.remove())")  # they cover this tree
                v = page.locator('.gview').bounding_box()
                if label == 'computer':
                    page.mouse.click(v['x'] + 3, v['y'] + 3)                                 # open ground: unpin
                segs = page.evaluate("""() => [...document.querySelectorAll('.gview .tree .hits [data-k="seg"]')].map((n) => {
                    const b = n.getBoundingClientRect(), x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
                    const t = document.elementFromPoint(x, y); const h = t && t.closest('[data-k]');
                    return { i: n.dataset.i, b: n.dataset.b, x, y, own: !!h && h.dataset.i === n.dataset.i, l: b.left, r: b.right, top: b.top, bottom: b.bottom }; })""")
                def point(x, y, tap=label == 'phone'):
                    if tap:
                        page.touchscreen.tap(x, y) if label == 'phone' else page.mouse.click(x, y)
                    else:
                        page.mouse.move(x, y)
                    on = page.evaluate("[...document.querySelectorAll('.gview .hits .on')].map((n) => n.dataset.k + ':' + (n.dataset.b === 'trunk' ? 'trunk' : n.dataset.i))")
                    return on[0] if on else None
                spots = {(s['i'], s['b']): s for s in segs if s['own']}
                got = {(i, b) for (i, b), s in spots.items() if point(s['x'], s['y']) in ((f'seg:{i}',) if b != 'trunk' else ('seg:trunk', 'branch:trunk'))}
                off = 12 if label == 'phone' else 7
                edge = max(segs, key=lambda s: s['r'])
                near = point(edge['r'] + off, (edge['top'] + edge['bottom']) / 2, tap=True)   # a click: hover never clears
                check(page, len(spots) >= 2 and got == set(spots) and near and near.split(':')[0] in ('seg', 'branch'),
                      f'Tree: each paper ({segw():.0f} px wide) is picked by a real {"tap" if label == "phone" else "hover"},'
                      f' and the tree {off} px off it {len(spots)} {sorted(set(spots) - got)} {near}', failures)
                page.locator('.gzoom button', has_text='Reset').click()                          # redraws, the animal back
                cr = page.locator(f'.gcreature[data-i="{wid}"]')
                cr.locator('input').fill('Hopper')
                cr.locator('select').select_option('owl')
                cr.locator('button.primary').click()
                page.wait_for_selector('.gview svg text >> text=Hopper')
                td = json.loads((repo / 'personal' / 'tree.json').read_text())
                check(page, td['creatures'][wid] == {'name': 'Hopper', 'animal': 'owl'} and td['seed'],
                      f'Tree: animal named, personal/tree.json written {td}', failures)
                page.locator('.gtools .wstate input').check()
                page.wait_for_selector('.gview svg text >> text=Beat maps')
                check(page, True, 'Tree: branch names shown', failures)
                page.locator('.gtools .wstate input').uncheck()
                page.wait_for_selector('.gview svg .hits')
                vb = lambda: page.evaluate("(() => { const b = document.querySelector('.gview svg').viewBox.baseVal; return [b.x, b.y, b.width, b.height]; })()")
                v0 = vb()
                page.locator('.gzoom button', has_text='+').click()
                check(page, vb()[2] < v0[2] * 0.75, f'Tree: zoom in {v0} -> {vb()}', failures)
                page.locator('.gzoom button', has_text='Reset').click()
                check(page, all(abs(a - b) < 0.05 for a, b in zip(vb(), v0)), f'Tree: Reset goes back to the first view {v0} {vb()}', failures)
                check(page, narrow(), 'Tree: no sideways scroll', failures)
                if shots:
                    page.locator('.gzoom button', has_text='Whole tree').click()
                    page.screenshot(path=f'{shots}/{label}-tree.png', full_page=True)
                    page.locator('.gzoom button', has_text='Reset').click()
                page.goto(base + '#/list')
                page.wait_for_selector('.card')
                if label == 'computer':
                    page.wait_for_selector('#gside .gmini svg')
                    check(page, 'seedling' in page.locator('#gside').inner_text(), 'wide screen: the tree in the side panel', failures)
                    if shots:
                        page.screenshot(path=f'{shots}/{label}-side.png')
                else:
                    check(page, not page.locator('#gside').is_visible(), 'phone: no side panel', failures)
                check(page, narrow(), 'board with the side panel: no sideways scroll', failures)

                # Status: usage, each agent with what it does, its entries, and a message box.
                page.goto(base + '#/status')
                page.wait_for_selector('.status-card .ulimit')
                check(page, 'A paper to read' in page.locator('.deadlines').inner_text()
                      and page.locator('.deadlines .dline.soon').count() == 1, 'Status warns of the upcoming deadline', failures)
                check(page, page.locator('.ulimit').count() == 3 and page.locator('.ufill.hi').count() == 1,
                      'usage bars (one near its limit)', failures)
                agent = page.locator('.agent', has_text='HIGH-session-a')
                check(page, 'Blocked' in page.locator('.status-card', has=agent).locator('h3').inner_text(),
                      'blocked agent under Blocked', failures)
                check(page, agent.locator('.alinks a', has_text='Q-0001').count() >= 1, 'blocked agent links its question', failures)
                check(page, 'drafting the run plan' in agent.inner_text(), 'what the agent is doing', failures)
                agent.locator('details.arecent summary').click()
                check(page, agent.locator('details.arecent a', has_text='Q-0001').count() == 1, "the agent's entries", failures)
                agent.locator('details.amsg summary').click()
                agent.locator('details.amsg textarea').fill('Do test 15 first.')
                agent.locator('details.amsg button.primary').click()
                page.wait_for_selector('details.amsg .status >> text=Sent')
                msgs = [json.loads(f.read_text()) for f in (repo / 'messages/aaaa0001').glob('*.json')]
                check(page, msgs and msgs[0]['text'] == 'Do test 15 first.' and msgs[0]['to'] == 'HIGH-session-a',
                      'message to the agent written', failures)
                # Cmd+Return (Ctrl+Return off a Mac) sends from the box typed in; not while an input method is composing.
                mod = 'Meta+Enter' if label == 'computer' else 'Control+Enter'
                ta = agent.locator('details.amsg textarea')
                ta.fill('Composing, not sent.')
                ta.evaluate("(t) => t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, ctrlKey: true, isComposing: true, bubbles: true }))")
                page.wait_for_timeout(300)
                ta.fill('Then test 16.')
                ta.press(mod)
                for _ in range(100):                                 # until the second message is written
                    if len(list((repo / 'messages/aaaa0001').glob('*.json'))) >= 2:
                        break
                    page.wait_for_timeout(100)
                texts = sorted(json.loads(f.read_text())['text'] for f in (repo / 'messages/aaaa0001').glob('*.json'))
                check(page, texts == ['Do test 15 first.', 'Then test 16.'] and ta.input_value() == '',
                      f'{mod} sends the message typed; not while composing {texts}', failures)
                check(page, narrow(), 'status: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-status.png', full_page=True)
                # Permission prompts: a `permission` item gets a badge and one-tap Approve/Deny; Status lists every decision.
                pid = loop(loop_bin, repo, 'post', 'question', '--from', 'HIGH-session-a', '--blocking',
                           'HIGH-session-a asks to run **Bash**. Flagged because: push to main/master.',
                           '--option', 'Approve', '--option', 'Deny')
                ip = repo / f'items/{pid}/item.json'
                it = json.loads(ip.read_text())
                it['title'] = 'Permission: Bash for HIGH-session-a: git push origin main'
                it['tags'] = ['permission']
                it['permission'] = {'request': 'r1', 'tool': 'Bash', 'target': 'git push origin main', 'cwd': '/w', 'reason': 'push to main/master'}
                it['questions'][0]['blocks'] = [{'type': 'text', 'md': '```\ngit push origin main\n```'}]
                ip.write_text(json.dumps(it))
                idx = json.loads((repo / 'index.json').read_text())
                for r in idx['items']:
                    if r['id'] == pid:
                        r['tags'], r['title'] = ['permission'], it['title']
                (repo / 'index.json').write_text(json.dumps(idx))
                (repo / 'state/permissions.json').write_text(json.dumps({'entries': [
                    {'id': 'r1', 'at': '2026-11-24T01:00:00Z', 'session': 'HIGH-session-a', 'tool': 'Bash', 'target': 'git push origin main',
                     'cwd': '/w', 'decision': 'asked', 'reason': 'push to main/master', 'by': 'rule'},
                    {'id': 'r0', 'at': '2026-11-24T00:59:00Z', 'session': 'LOW-x', 'tool': 'Read', 'target': '/w/' + 'long/' * 80 + 'a.py',
                     'cwd': '/w', 'decision': 'allow', 'reason': 'reads files', 'by': 'rule'}]
                    + [{'id': f'o{k}', 'at': '2026-11-23T00:00:00Z', 'session': 'MED-y', 'tool': 'Read', 'target': f'/w/{k}.py',
                        'cwd': '/w', 'decision': 'allow', 'reason': 'reads files', 'by': 'rule'} for k in range(12)]}))
                page.goto(base + '#/list/question')
                page.reload()
                page.locator('.card', has_text=pid).wait_for()
                check(page, page.locator('.card', has_text=pid).locator('.badge.perm').count() == 1, 'Permission: badge on its card', failures)
                page.goto(base + f'#/item/{pid}')
                page.wait_for_selector('.permbar .perm-yes')
                check(page, 'git push origin main' in page.locator('.question pre').first.inner_text(), 'Permission: the exact command shown', failures)
                page.locator('.permbar .perm-yes').dispatch_event('click')
                page.wait_for_selector('.permbar .status >> text=Approved')
                ans = [json.loads(f.read_text()) for f in (repo / f'answers/{pid}').glob('*.json')]
                check(page, len(ans) == 1 and ans[0]['choice'] == 'Approve' and ans[0]['answers'][0]['choice'] == 'Approve',
                      f'Permission: one tap writes the Approve answer {ans}', failures)
                check(page, page.locator('.permbar .perm-no').is_disabled(), 'Permission: no second answer after sending', failures)
                check(page, narrow(), 'permission item: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-permission.png', full_page=True)
                page.goto(base + '#/status')
                page.reload()
                page.wait_for_selector('.perms .permrow')
                rows = page.locator('.perms > .permrow')
                check(page, rows.count() == 12 and page.locator('.perms details.pmore .permrow').count() == 2,
                      f'Status: the latest 12 permission decisions, older folded ({rows.count()})', failures)
                check(page, 'asked you' in rows.nth(0).inner_text() and 'git push origin main' in rows.nth(0).inner_text()
                      and 'auto-approved' in rows.nth(1).inner_text(), 'Status: permission decisions newest first, labelled', failures)
                check(page, narrow(), 'status with permissions: no sideways scroll', failures)
                if shots:
                    page.locator('.perms').screenshot(path=f'{shots}/{label}-permissions.png')
                # The Permission view (ledger: status rows carry `permission`; patched in for the installed loop): hook
                # prompts, usage-guard denials (Approve sends the session an urgent "approve") and other dialogs.
                stp = repo / 'state/status.json'
                st = json.loads(stp.read_text())
                for r in st['agents']:
                    if r['name'] == 'HIGH-session-a':
                        r['permission'] = {'kind': 'dialog'}          # covered by its permission item: listed once
                guard = {'kind': 'guard', 'tool': 'Bash', 'target': 'python run_calibration.py --seeds 5',
                         'why': "USAGE GUARD: weekly usage is at 96%. Running a command needs the user's approval until the weekly reset.",
                         'since': '2026-11-24T00:00:00Z'}
                st['agents'] += [
                    {'name': 'MED-guarded', 'job': 'bbbb0002', 'state': 'blocked', 'why': 'waiting for approval: Bash python run_calibration.py --seeds 5',
                     'running': True, 'items': [], 'recent': [], 'updated': '2026-11-24T00:00:00Z', 'permission': guard},
                    {'name': 'LOW-dialog', 'job': 'bbbb0003', 'state': 'blocked', 'why': 'permission prompt in the session',
                     'running': True, 'items': [], 'recent': [], 'updated': '2026-11-24T00:00:00Z', 'permission': {'kind': 'dialog'}}]
                stp.write_text(json.dumps(st))
                page.reload()
                page.locator('.agent', has_text='MED-guarded').locator('a.permlink').click()
                page.wait_for_selector('.permwait')
                check(page, page.locator('.meta a.on').get_attribute('data-meta') == 'work' and page.locator('.tabs a.on').get_attribute('href') == '#/permission'
                      and page.locator('.tabs a.on .nb').inner_text() == '3',
                      'Permission: a tab under Agents, with its count, reached from a blocked Status row', failures)
                check(page, page.locator(f'.permwait[data-item="{pid}"]').count() == 1
                      and page.locator('.permwait[data-agent="HIGH-session-a"]').count() == 0,
                      'Permission: a hook prompt is listed once, as its item', failures)
                g = page.locator('.permwait[data-agent="MED-guarded"]')
                check(page, 'python run_calibration.py --seeds 5' in g.inner_text() and 'weekly usage is at 96%' in g.inner_text()
                      and 'usage guard' in g.inner_text(), 'Permission: a guard denial shows the session, the call and why', failures)
                check(page, 'answer it in the session' in page.locator('.permwait[data-agent="LOW-dialog"]').inner_text(),
                      'Permission: another dialog says to answer it in the session', failures)
                check(page, narrow(), 'permission view: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-permission-view.png', full_page=True)
                g.locator('.perm-yes').click()
                g.locator('.status', has_text='Approved').wait_for()
                sent = [json.loads(f.read_text()) for f in (repo / 'messages/bbbb0002').glob('*.json')]
                check(page, len(sent) == 1 and sent[0]['text'] == 'approve' and sent[0]['urgent'] is True and sent[0]['to'] == 'MED-guarded',
                      f'Permission: Approve sends the session an urgent "approve" {sent}', failures)
                # A PR-review bundle (ledger: spec "bundle"; the installed loop may predate it, so it is patched in): a row per PR
                # with its class and why, Approve all low, Changes with a note, sent as per-PR verdicts; Status shows triage accuracy.
                sec = lambda k: {'type': 'section', 'id': f'ca-{k}', 'title': f'CA #{k}', 'summary': f'what #{k} does',
                                 'blocks': [{'type': 'text', 'md': f'Review of #{k}.'}]}
                (repo.parent / 'bundle.json').write_text(json.dumps({'title': 'Bundle CA-3a',
                    'blocks': [{'type': 'text', 'md': 'Three PRs.'}] + [sec(k) for k in (650, 651, 652)]}))
                bid = loop(loop_bin, repo, 'post', 'review', '--from', 'merge-coordinator', '--category', 'pr',
                           '--spec', str(repo.parent / 'bundle.json'))
                bp = repo / f'items/{bid}/item.json'
                it = json.loads(bp.read_text())
                mkpr = lambda k, cls, why: {'repo': 'CA', 'pr': k, 'head': 'abc', 'url': f'https://github.com/org/ca/pull/{k}',
                                            'class': cls, 'why': why, 'class_facts': [], 'predicted_verdict': 'approve',
                                            'predicted_reason': 'r', 'author_session': 'IMPLEMENT-ca', 'review_section': f'ca-{k}'}
                it['bundle'] = {'id': 'CA-3a', 'title': 'CA-3a', 'prs': [mkpr(650, 'high', 'changes the solver API'),
                                                                         mkpr(651, 'low', 'docs only'), mkpr(652, 'low', 'a test only')]}
                it['page'] = 'pr-review'
                bp.write_text(json.dumps(it))
                # One list of content and PR entries, each labelled by what it has (C-0001: no blocks, a plain link).
                page.goto(base + '#/list/review')
                page.reload()
                page.locator('.switch button', has_text='All').click()
                page.wait_for_selector(f'.cards .card >> text={bid}')
                ids = page.locator('.cards .card .id').all_inner_texts()
                chips = {c.locator('.id').inner_text(): c.locator('.badge.kind').all_inner_texts() for c in page.locator('.cards .card').all()}
                check(page, 'C-0001' in ids and chips.get(bid) == ['content', 'PR'] and chips.get('C-0001') == [] and narrow(),
                      f'Review: one list of C- and R- entries with content / PR chips, no sideways scroll {chips}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-review-tab.png', full_page=True)
                page.locator('.switch button', has_text='PRs').click()
                page.wait_for_selector('.switch button.on >> text=PRs')
                prs = page.locator('.cards .card .id').all_inner_texts()
                check(page, prs == [bid], f'Review: the PRs filter shows the PR entries {prs}', failures)
                page.locator('.switch button', has_text='All').click()
                page.goto(base + f'#/item/{bid}')
                page.reload()
                page.wait_for_selector('.bundle .bpr')
                rows = page.locator('.bundle .bpr')
                check(page, rows.count() == 3 and page.locator('.bundle .bpr.cls-high').count() == 1
                      and 'changes the solver API' in rows.nth(0).inner_text() and '0 of 3' in page.locator('.bundle').inner_text(),
                      'Bundle: a row per PR with its class and why', failures)
                order = page.evaluate('''() => [...document.querySelectorAll('#main > *')].map((e) => e.className.split(' ')[0])''')
                check(page, order.index('blocks') < order.index('bundle') < order.index('answer')
                      and page.locator('.item-head .badge.kind').all_inner_texts() == ['content', 'PR'],
                      f'Bundle: content first, the PR rows at the bottom above Your review; chips content and PR {order}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-review-bundle.png', full_page=True)
                if label == 'computer':          # a PR entry with no content still renders, and says so
                    bare = loop(loop_bin, repo, 'post', 'review', 'PR 77', '--from', 'LOW-x', '--category', 'pr',
                                '--link', 'https://github.com/org/repo/pull/77')
                    page.goto(base + f'#/item/{bare}')
                    page.reload()
                    page.wait_for_selector('.no-content')
                    check(page, page.locator('.item-head .badge.kind').all_inner_texts() == ['PR']
                          and page.locator('.answer .choice-btn', has_text='Reviewed: fine').count() == 1,
                          'A PR entry with no blocks renders: a note, the PR chip and its verdict', failures)
                    loop(loop_bin, repo, 'close', bare)
                    page.goto(base + f'#/item/{bid}')
                    page.reload()
                    page.wait_for_selector('.bundle .bpr')
                page.locator('.bundle .bapprove-low').click()
                check(page, page.locator('.bundle .bpr.cls-low .v-approve.on').count() == 2
                      and page.locator('.bundle .bpr.cls-high .v-approve.on').count() == 0
                      and '2 verdicts chosen' in page.locator('.answer').inner_text(), 'Bundle: Approve all low marks only the low rows', failures)
                page.locator('.answer textarea').fill('Thanks.')
                page.locator('.bundle .bpr.cls-high .v-changes').click()
                page.locator('.bundle .bpr.cls-high textarea').fill('add a test')
                check(page, page.locator('.answer textarea').input_value() == 'Thanks.' and '3 verdicts chosen' in page.locator('.answer').inner_text(),
                      'Bundle: choosing a verdict keeps the comment typed', failures)
                page.locator('.bundle .bpr.cls-high .bsec').click()
                check(page, page.locator('details.section#ca-650').get_attribute('open') is not None
                      and page.locator('details.section#ca-651').get_attribute('open') is None, 'Bundle: Review ↑ opens its section', failures)
                # Cmd+Return (Ctrl+Return off a Mac) in a PR's note presses the item's Send review.
                page.locator('.bundle .bpr.cls-high textarea').press('Meta+Enter' if label == 'computer' else 'Control+Enter')
                page.wait_for_selector('.bundle >> text=3 of 3 with your verdict')
                ans = [json.loads(f.read_text()) for f in (repo / f'answers/{bid}').glob('*.json')]
                check(page, len(ans) == 1 and ans[0]['text'] == 'Thanks.' and ans[0]['prs'] == [
                    {'repo': 'CA', 'pr': 650, 'head': 'abc', 'verdict': 'changes', 'text': 'add a test'},
                    {'repo': 'CA', 'pr': 651, 'head': 'abc', 'verdict': 'approve', 'text': ''},
                    {'repo': 'CA', 'pr': 652, 'head': 'abc', 'verdict': 'approve', 'text': ''}],
                      f'Bundle: one answer with a verdict per PR, each with the head it was for {ans}', failures)
                check(page, 'You sent: changes — add a test' in rows.nth(0).inner_text() and not page.locator('.bundle .bapprove-low').count(),
                      'Bundle: sent verdicts shown on their rows', failures)
                check(page, narrow(), 'bundle: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-bundle.png', full_page=True)
                # Each row follows its PR: Approve sent -> Approve off (shown as sent), Changes still on; Changes sent ->
                # both on; merged -> no buttons, "Merged"; a new head since the verdict -> both on, "New version since
                # your verdict", and it needs a verdict again.
                btns = lambda i: page.evaluate(f"""() => {{ const r = document.querySelectorAll('.bundle .bpr')[{i}];
                    const b = (v) => {{ const x = r.querySelector('.v-' + v); return x ? (x.disabled ? 'off' : 'on') : 'none'; }};
                    return [b('approve'), b('changes'), (r.querySelector('.bstate') || {{}}).textContent || '',
                            (r.querySelector('.v-approve') || {{}}).textContent || '']; }}""")
                check(page, btns(0) == ['on', 'on', '', 'Approve'] and btns(1) == ['off', 'on', '', 'Approved'] and btns(2) == ['off', 'on', '', 'Approved'],
                      f'Bundle: Approve sent turns Approve off; Changes stays on {[btns(i) for i in range(3)]}', failures)
                it = json.loads(bp.read_text())
                it['bundle']['prs'][1]['state'] = 'merged'
                it['bundle']['prs'][2]['head'] = 'def'
                bp.write_text(json.dumps(it))
                page.reload()
                page.wait_for_selector('.bundle .bpr .bstate')
                r1, r2 = rows.nth(1).inner_text(), rows.nth(2).inner_text()
                check(page, btns(1) == ['none', 'none', 'Merged', ''] and rows.nth(1).locator('textarea').count() == 0
                      and btns(2) == ['on', 'on', 'New version since your verdict', 'Approve'] and '(for an earlier version)' in r2
                      and btns(0) == ['on', 'on', '', 'Approve'] and '2 of 3 with your verdict' in page.locator('.bundle').inner_text()
                      and page.locator('.bundle .bapprove-low').inner_text() == 'Approve all low (1)',
                      f'Bundle: a merged row is locked; a new head turns its buttons on again {[btns(i) for i in range(3)]} {r1!r} {r2!r}', failures)
                if shots:
                    page.locator('.bundle').screenshot(path=f'{shots}/{label}-bundle-states.png')
                # A new head the merge coordinator carried (`loop update --carry`: row carry) keeps the verdict on the old
                # head; row 2's new head, not carried, still waits for a verdict (store #28, Q-0034).
                it = json.loads(bp.read_text())
                it['bundle']['prs'][0].update(head='abd', carry=['abc'], head_since='2026-01-01T00:00:00Z')
                bp.write_text(json.dumps(it))
                page.reload()
                page.wait_for_selector('.bundle .bpr .bstate')
                r0 = rows.nth(0).inner_text()
                check(page, 'You sent: changes — add a test' in r0 and '(for an earlier version)' not in r0
                      and btns(0) == ['on', 'on', '', 'Approve'] and btns(2)[2] == 'New version since your verdict'
                      and '2 of 3 with your verdict' in page.locator('.bundle').inner_text(),
                      f'Bundle: a carried head keeps its verdict; a new head not carried waits again {[btns(i) for i in range(3)]} {r0!r}', failures)
                if shots:
                    page.locator('.bundle').screenshot(path=f'{shots}/{label}-bundle-carry.png')
                (repo / 'state/pr_triage.json').write_text(json.dumps({'classes': {
                    'high': {'reviews': 1, 'answered': 1, 'change_requests': 1, 'agreed': 0, 'agreement': 0.0},
                    'low': {'reviews': 2, 'answered': 2, 'change_requests': 0, 'agreed': 2, 'agreement': 1.0}}, 'recent': []}))
                page.goto(base + '#/status')
                page.reload()
                page.wait_for_selector('.triage tr[data-class="low"]')
                check(page, page.locator('.triage tr[data-class="low"]').inner_text().split('\t')[-1].strip() == '100% (2/2)'
                      and '0% (0/1)' in page.locator('.triage tr[data-class="high"]').inner_text(), 'Status: triage accuracy per class', failures)
                # Drafts (the owner, 2026-11-24): unsent text survives a redraw by the item's poll, coming back to the tab after
                # 20 s (a full redraw), and leaving the view and coming back; a successful send clears it.
                def back_to_tab():
                    page.evaluate("() => { const real = Date.now; Date.now = () => real() + 60_000; document.dispatchEvent(new Event('visibilitychange')); Date.now = real; }")
                    page.wait_for_timeout(600)
                did = loop(loop_bin, repo, 'post', 'question', 'Which mesh for the draft test?', '--from', 'MED-y', '--option', 'coarse', '--option', 'fine')
                page.goto(base + f'#/item/{did}')
                page.reload()
                page.wait_for_selector('.answer textarea')
                page.locator('.answer textarea').fill('half a reply')
                page.locator('.question details.detail textarea').fill('half a detail request')
                page.locator('.question .qnote').fill('half a note')
                page.evaluate('window.LoopApp.refresh()')
                page.wait_for_timeout(400)
                back_to_tab()
                page.goto(base + '#/list')
                page.wait_for_selector('.card')
                page.goto(base + f'#/item/{did}')
                page.wait_for_selector('.answer textarea')
                kept = [page.locator('.answer textarea').input_value(), page.locator('.question details.detail textarea').input_value(),
                        page.locator('.question .qnote').input_value()]
                check(page, kept == ['half a reply', 'half a detail request', 'half a note'],
                      f'Drafts: an item\'s reply, detail request and note survive redraws and leaving the item {kept}', failures)
                page.locator('.answer button.primary').click()
                page.wait_for_selector('.answer .given')
                page.goto(base + '#/list')
                page.wait_for_selector('.card')
                page.goto(base + f'#/item/{did}')
                page.wait_for_selector('.answer .given')
                left = [page.locator('.answer textarea').input_value(), page.locator('.question .qnote').input_value(),
                        page.locator('.question details.detail textarea').input_value()]
                check(page, left == ['', '', 'half a detail request'],
                      f'Drafts: sending the answer clears its drafts, not the unsent detail request {left}', failures)
                # T-0167: an answered item that `loop update --reopen` opens again says its answer is for an older version.
                loop(loop_bin, repo, 'pull')
                (tmp_l / 'v2.json').write_text(json.dumps({'blocks': [{'type': 'text', 'md': 'A finer mesh is now possible.'}]}))
                loop(loop_bin, repo, 'update', did, '--spec', str(tmp_l / 'v2.json'), '--reopen')
                page.goto(base + '#/list')
                page.reload()
                card = page.locator('.card', has_text='Which mesh for the draft test?')
                card.wait_for()
                check(page, card.locator('.badge.reopened').inner_text() == 'new version since your answer'
                      and card.locator('.badge.ok').count() == 0, 'Reopened: the card says new version since your answer', failures)
                if shots:
                    card.screenshot(path=f'{shots}/{label}-reopened-card.png')
                page.goto(base + f'#/item/{did}')
                page.wait_for_selector('.item-head')
                check(page, page.locator('.item-head .badge.reopened').count() == 1, 'Reopened: the item page says so too', failures)
                if shots:
                    page.locator('.item-head').screenshot(path=f'{shots}/{label}-reopened-item.png')
                page.goto(base + '#/status')
                page.wait_for_selector('details.amsg')
                agent = page.locator('.agent', has_text='HIGH-session-a').first
                agent.locator('details.amsg summary').click()
                agent.locator('details.amsg textarea').fill('a message half written')
                page.locator('.foot').click()                       # clicks off it
                back_to_tab()
                page.goto(base + '#/list')
                page.wait_for_selector('.card')
                page.goto(base + '#/status')
                page.wait_for_selector('details.amsg')
                agent = page.locator('.agent', has_text='HIGH-session-a').first
                check(page, agent.locator('details.amsg').get_attribute('open') is not None
                      and agent.locator('details.amsg textarea').input_value() == 'a message half written',
                      'Drafts: a message to an agent is kept (its box reopens) after clicking off, redraws and leaving Status', failures)
                agent.locator('details.amsg button.primary').click()
                page.wait_for_selector('details.amsg .status >> text=Sent')
                check(page, page.evaluate("() => localStorage.getItem('loop.draft.agent.HIGH-session-a.message')") is None,
                      'Drafts: sending the message clears its draft', failures)
                # The hive beside the tree (LOOP the queen in the middle of the comb, a cluster of cells per session sized
                # by tokens, lit by role, capped when blocked, bees flying when working, trails for messages).
                st = json.loads((repo / 'state/status.json').read_text())
                mk = lambda name, state, **kw: {'name': name, 'job': name[:8], 'state': state, 'running': state != 'stalled',
                                                'why': '', 'working_on': f'{name} at work', 'recent': [], 'items': [], **kw}
                st['agents'] = [mk('LOOP', 'working', loop=True), mk('HIGH-session-a', 'blocked', items=['Q-0001'], why='waiting on the owner',
                                recent=[{'id': 'Q-0001', 'title': 'Which step size for the run?', 'tab': 'question', 'status': 'question', 'blocking_now': True}]),
                                mk('HIGH-paper', 'working'), mk('MED-y', 'stalled', idle_with_work=['T-0001'], maintenance_alerted='2026-11-27T03:05:00Z'), mk('LOW-x', 'working'), mk('IMPLEMENT-app', 'working')]
                for a, tok in zip(st['agents'], [9e6, 4e6, 2.5e7, 3e5, 1e6, 1.2e7]):
                    a['week_tokens'] = {'total': tok, 'output': tok * 0.01, 'input': tok * 0.002, 'cache_write': tok * 0.1, 'cache_read': tok * 0.888}
                st.setdefault('usage', {})['week_start'] = '2026-11-19T07:00:00+13:00'
                (repo / 'state/status.json').write_text(json.dumps(st))
                msgs = [{'at': f'2026-11-23T0{k}:00:00Z', 'from': fr, 'to': to, 'text': f'fixture message {k}'}
                        for k, (fr, to) in enumerate([('LOOP', 'HIGH-paper'), ('HIGH-paper', 'LOOP'), ('LOOP', 'HIGH-paper'),
                                                      ('IMPLEMENT-app', 'LOOP'), ('old-session', 'LOW-x')])]
                (repo / 'state/messages.json').write_text(json.dumps({'messages': msgs, 'pairs': [
                    {'a': 'HIGH-paper', 'b': 'LOOP', 'count': 3, 'last': msgs[2]['at']},
                    {'a': 'IMPLEMENT-app', 'b': 'LOOP', 'count': 1, 'last': msgs[3]['at']},
                    {'a': 'LOW-x', 'b': 'old-session', 'count': 1, 'last': msgs[4]['at']}]}))
                page.goto(base + '#/status')
                page.reload()
                page.locator('.agent', has_text='IMPLEMENT-app').wait_for()
                names = page.locator('.agent.working .arow b').all_inner_texts()
                check(page, names == ['LOOP', 'IMPLEMENT-app', 'HIGH-paper', 'LOW-x'], f'Status: sessions by role, IMPLEMENT after LOOP, then high, low {names}', failures)
                dot = page.locator('.agent', has_text='IMPLEMENT-app').locator('.rdot').evaluate('(n) => getComputedStyle(n).backgroundColor')
                check(page, dot == 'rgb(63, 143, 224)', f'Status: IMPLEMENT has the blue of its lit cells {dot}', failures)
                page.goto(base + '#/list')
                page.locator('.card .from .rdot').first.wait_for()
                who = page.locator('.card .from').first.inner_text()
                dot = page.locator('.card .from .rdot').first.evaluate('(n) => getComputedStyle(n).backgroundColor')
                want = {'HIGH': 'rgb(224, 72, 47)', 'IMPLEMENT': 'rgb(63, 143, 224)', 'MED': 'rgb(240, 169, 42)', 'LOW': 'rgb(95, 176, 74)'}
                check(page, dot == want.get(who.split('-')[0], want['MED']), f'Agents: a card shows its session in its role colour {who!r} {dot}', failures)
                # Board order: the poster first (LOOP, IMPLEMENT, then high, med, low priority), then the item's importance.
                # The index here is in importance order only, so the app's own sort puts a low IMPLEMENT item above HIGH.
                iid = loop(loop_bin, repo, 'post', 'question', 'An IMPLEMENT question', '--from', 'IMPLEMENT-app', '--importance', 'low')
                mid = loop(loop_bin, repo, 'post', 'question', 'A MED question', '--from', 'MED-q', '--importance', 'high')
                hid = loop(loop_bin, repo, 'post', 'question', 'A low HIGH question', '--from', 'HIGH-q', '--importance', 'low')
                idx = json.loads((repo / 'index.json').read_text())
                imp = {'high': 0, 'med': 1, 'low': 2}
                idx['items'].sort(key=lambda r: imp.get(r.get('importance'), 1))
                (repo / 'index.json').write_text(json.dumps(idx))
                page.goto(base + '#/list/question')
                page.reload()
                page.locator('.switch button', has_text='All').click()
                page.locator('.card', has_text=iid).wait_for()
                rank = ['LOOP', 'IMPLEMENT', 'HIGH', 'MED', 'LOW']
                froms = [t.split(' · ')[0].strip() for t in page.locator('.card .from').all_inner_texts()]
                ranks = [rank.index(f.split('-')[0]) if f.split('-')[0] in rank else 3 for f in froms]
                ids = [t.strip() for t in page.locator('.card .top .id').all_inner_texts()]
                check(page, ranks == sorted(ranks) and ids.index(iid) < ids.index(hid) < ids.index(mid),
                      f'Board: cards by poster (LOOP, IMPLEMENT, high, med, low), a low IMPLEMENT item above a low HIGH one, a high MED one below {froms}', failures)
                check(page, page.locator('.card', has_text=iid).locator('.imp').text_content() == 'low', 'Board: the item keeps its own importance label', failures)
                # The hive beside the tree, on the Hive tab: its old addresses (#/tree, #/hills) open it too.
                for old in ('#/tree', '#/hills'):
                    page.goto(base + '#/list')
                    page.wait_for_selector('.card')
                    page.goto(base + old)
                    page.wait_for_selector('.gview .hive .hits [data-k="cluster"]')
                    check(page, page.evaluate('location.hash') == '#/hive' and page.locator('.meta a.on').inner_text() == 'Hive',
                          f'{old} opens the Hive tab', failures)
                names = page.locator('.meta a').all_inner_texts()
                check(page, 'Hive' in names and 'Tree' not in names and 'Hills' not in names,
                      f'The header has a Hive tab, no Tree or Hills tab {names}', failures)
                F = '.gview .hive'
                check(page, page.locator(f'{F} [data-k="cluster"]').count() == 7, 'Hive: one cluster per agent, and one for an agent only in the messages', failures)
                # Idle with work (a task to do, neither working nor blocked): a "!" on MED-y's cluster; tapped, its tasks and
                # when the maintainer was told.
                bang = page.evaluate("[...document.querySelectorAll('.gview .idlebang')].map((g) => +g.dataset.c)")
                check(page, len(bang) == 1, f'Idle with work: one "!" on a cluster {bang}', failures)
                page.locator(f'{F} .hits g[data-k="cluster"][data-i="{bang[0]}"] rect').first.dispatch_event('click')
                idle = page.locator('.hinfo .idlework').inner_text()
                check(page, 'MED-y' in page.locator('.hinfo').inner_text() and 'T-0001 Write the methods section' in idle
                      and 'Maintenance alerted at' in idle, f'Idle with work: tapping it shows its tasks and the alert {idle!r}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-idle-badge.png')
                # The flowers on the meadow are the tasks queued for the agents (status.json usage.food, from the ledger's
                # task list), each in its session's colour; LOOP, tapped, names them per session and links to the Tasks tab;
                # with none there are no flowers.
                flowers = lambda: page.evaluate("""() => [...document.querySelectorAll('.gview .hive .flower')]
                    .map((g) => [g.dataset.for, g.lastElementChild.previousElementSibling.getAttribute('fill')])""")
                def food_is(total, per):
                    stf = json.loads((repo / 'state/status.json').read_text())
                    stf['usage']['food'] = {'total': total, 'per_session': per}
                    (repo / 'state/status.json').write_text(json.dumps(stf))
                def sky_at(age_s=0, **u):
                    (repo / 'state/usage.json').write_text(json.dumps({'resets': 'Nov 26, 7am (Pacific/Auckland)', 'at': int(time.time()) - age_s, **u}))
                    page.reload()
                    page.wait_for_selector('.gview .hive .hits [data-k="cluster"]')
                food_is(5, {'HIGH-paper': 3, 'IMPLEMENT-app': 2})
                sky_at(pct=26, held=False, override=False)
                page.locator(f'{F} .hits g[data-k="cluster"][data-i="0"] rect').last.dispatch_event('click')
                lab = page.locator('.hinfo .ausage.food').inner_text()
                check(page, lab.startswith('5 tasks queued for the agents (HIGH-paper 3, IMPLEMENT-app 2)')
                      and flowers() == [['HIGH-paper', '#e0482f']] * 3 + [['IMPLEMENT-app', '#3f8fe0']] * 2
                      and page.locator('.hinfo .ausage.food a[href="#/tasks"]').count() == 1,
                      f'Hive: a flower for each task queued, in its session\'s colour; LOOP links to the task list {lab!r} {flowers()}', failures)
                # A tap on the flowers opens LOOP too.
                page.keyboard.press('Escape')
                page.locator(f'{F} .hits g[data-k="cluster"][data-i="0"] rect').first.dispatch_event('click')
                check(page, 'the queen (LOOP)' in page.locator('.hinfo').inner_text() and page.locator('.hinfo .ausage.food').count() == 1,
                      'Hive: tapping the flowers opens LOOP, the queen, with the queue', failures)
                food_is(0, {})
                sky_at(pct=26, held=False, override=False)
                page.locator(f'{F} .hits g[data-k="cluster"][data-i="0"] rect').last.dispatch_event('click')
                lab = page.locator('.hinfo .ausage.food').inner_text()
                check(page, flowers() == [] and lab.startswith('Nothing queued: give them something to do'), f'Hive: nothing queued, no flowers {lab!r}', failures)
                # The maintainer (status.json usage.maintainer) is a guard bee under the cluster it works with;
                # tapped, who it works with and why; when it moves, it walks there across the comb.
                def guard_at(at):
                    stf = json.loads((repo / 'state/status.json').read_text())
                    stf['usage']['maintainer'] = {'name': 'maintenance', 'at': at, 'why': 'restarting it',
                                                  'since': dt.datetime.now(dt.timezone.utc).isoformat(), 'source': 'said'}
                    (repo / 'state/status.json').write_text(json.dumps(stf))
                guard_at('MED-y')
                sky_at(pct=26, held=False, override=False)
                bx = page.evaluate("+document.querySelector('.gview .guard').dataset.x")
                page.locator(f'{F} .hits [data-k="guard"]').dispatch_event('click')
                bi = page.locator('.hinfo').inner_text()
                check(page, page.locator('.gview .guard').count() == 1 and 'Working with MED-y: restarting it' in bi and 'it said so' in bi
                      and 'the maintainer, a guard bee' in bi, f'Guard bee: under the cluster it works with; tapped, who and why {bi!r}', failures)
                page.keyboard.press('Escape')
                guard_at('HIGH-paper')
                sky_at(pct=26, held=False, override=False)
                walk = page.evaluate("""() => { const g = document.querySelector('.gview .guard');
                  return [g.dataset.at, +g.dataset.x, g.style.transition, g.style.transform]; }""")
                check(page, walk[0] == 'HIGH-paper' and walk[1] != bx and 'transform' in walk[2] and float(walk[3][10:].split('px')[0]) == walk[1],
                      f'Guard bee: it walks from MED-y to its new cluster {walk}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-guard.png')
                sky_at(pct=26, held=False, override=False)
                walk = page.evaluate("() => document.querySelector('.gview .guard').style.transition")
                check(page, walk == '', f'Guard bee: no walk while it stays put {walk!r}', failures)
                # GOD (named GOD or god-...) is a hummingbird with a notepad hovering left of the comb, not a cluster; tapped, its
                # latest profile and its open questions (items from GOD in index.json).
                pq = loop(loop_bin, repo, 'post', 'question', 'Trial a cheaper model for specified work?', '--from', 'GOD')
                pc = loop(loop_bin, repo, 'post', 'review', 'Agent setup profile: where the tokens go', '--from', 'GOD', '--importance', 'med',
                          '--link', 'https://example.org/profile')
                pq, pc = (re.search(r'[QCR]-\d{4}', x).group(0) for x in (pq, pc))
                stf = json.loads((repo / 'state/status.json').read_text())
                stf['agents'].append(mk('god-agent-efficiency-profiling', 'stalled'))
                (repo / 'state/status.json').write_text(json.dumps(stf))
                sky_at(pct=26, held=False, override=False)
                page.locator(f'{F} .hits [data-k="badger"]').dispatch_event('click')
                gi = page.locator('.hinfo').inner_text()
                clusters = page.evaluate("() => [...document.querySelectorAll('.gview .hive text')].map((t) => t.textContent)")
                hovers = page.evaluate("""() => { const b = document.querySelector('.gview .badger').getBoundingClientRect(),
                    c = document.querySelector('.gview .hive .comb').getBoundingClientRect();
                    return b.right <= c.left + 1 && b.top >= c.top - 1 && b.bottom <= c.bottom; }""")
                check(page, page.locator('.gview .badger').count() == 1 and hovers and not any('god-agent' in h for h in clusters)
                      and re.search(rf'Latest profile:\s*{pc}', gi) and re.search(rf'Open questions:\s*{pq}', gi)
                      and page.locator(f'.hinfo a[href="#/item/{pc}"]').count() == 1,
                      f'Hummingbird: GOD left of the comb, no cluster; tapped, its profile and open questions {gi!r}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-badger.png', full_page=True)
                page.keyboard.press('Escape')
                stf['agents'] = [a for a in stf['agents'] if a['name'] != 'god-agent-efficiency-profiling']
                (repo / 'state/status.json').write_text(json.dumps(stf))
                food_is(5, {'HIGH-paper': 3, 'IMPLEMENT-app': 2})
                sky_at(pct=26, held=False, override=False)
                # Day: a sun with the weekly percentage above it; tapped (a phone) or hovered (a computer), every usage figure.
                sun = page.evaluate("""() => { const s = document.querySelector('.gview svg .sun circle'), l = document.querySelector('.gview svg .sunlabel');
                  return { sun: !!s, label: l && l.textContent, night: !!document.querySelector('.gview svg.scene.night') }; }""")
                check(page, sun == {'sun': True, 'label': '26%', 'night': False}, f'Sky: a sun labelled with the weekly usage {sun}', failures)
                # The 5-hour usage (status.json usage.limits "Session", 43%) is a cloud over the sun, its percentage in it;
                # the sky turns overcast.
                cl = page.evaluate("""() => { const l = document.querySelector('.gview svg .cloud .cloudlabel');
                  return { label: l && l.textContent, sky: document.querySelector('.gview svg.scene > rect').getAttribute('fill') }; }""")
                check(page, cl['label'] == '43%' and cl['sky'] not in ('#f3f2ea', None), f'Sky: a cloud with the 5-hour usage over the sun, "43%" in it, the sky greyer {cl}', failures)
                page.locator('.gzoom button', has_text='Reset').click()
                page.keyboard.press('Escape')                                            # unpin the food's info: a hover never replaces a pinned one
                b = page.locator('.gview .hits [data-k="sky"]').bounding_box()
                if label == 'phone':
                    page.touchscreen.tap(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
                else:
                    page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
                page.wait_for_selector('.ginfo .skyinfo')
                info = page.locator('.ginfo').inner_text()
                check(page, all(x in info for x in ('Weekly usage 26% · resets Nov 26 7am', '43%', 'resets Nov 23', 'Hold off', 'Guard on',
                                                    'Woken by Urgent messages none', '5-hour pace keeping up with the time gone')),
                      f'Sky: {"tapping" if label == "phone" else "hovering"} the sun shows every usage figure {info!r}', failures)
                if shots:
                    page.locator('.ginfo').screenshot(path=f'{shots}/{label}-sky-info.png')
                page.locator('.gview .hits [data-k="sky"]').dispatch_event('click')     # pinned
                page.keyboard.press('Escape')
                check(page, page.locator('.ginfo .skyinfo').count() == 0, 'Sky: Escape closes the usage panel', failures)
                # The cloud greys by pace: the fixture's 5-hour window reset long ago, so its 43% keeps up (a white
                # cloud); with the reset 4 h away (1 h of 5 gone, 20%) the 43% runs 23 points ahead: a grey cloud.
                cloud_fill = lambda: page.evaluate("""() => document.querySelector('.gview svg .cloud > g:nth-child(2)').getAttribute('fill')""")
                white = cloud_fill()
                stf = json.loads((repo / 'state/status.json').read_text())
                ses = next(l for l in stf['usage']['limits'] if l['name'] == 'Session')
                old_resets, r = ses['resets'], time.gmtime(time.time() + 4 * 3600)
                ses['resets'] = f"{time.strftime('%b', r)} {r.tm_mday} at {(r.tm_hour % 12) or 12}:{r.tm_min:02d}{'pm' if r.tm_hour >= 12 else 'am'}"
                (repo / 'state/status.json').write_text(json.dumps(stf))
                sky_at(pct=26, held=False, override=False)
                grey = cloud_fill()
                page.locator('.gview .hits [data-k="sky"]').dispatch_event('click')
                pace = page.locator('.ginfo .skyinfo').inner_text()
                check(page, white == '#ffffff' and grey not in ('#ffffff', None) and '5-hour pace 23 points ahead of the time gone' in pace,
                      f'Sky: the cloud greys when the 5-hour usage runs ahead of the time gone {white} {grey} {pace!r}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-cloud-pace.png')
                page.keyboard.press('Escape')
                ses['resets'] = old_resets
                (repo / 'state/status.json').write_text(json.dumps(stf))
                # Over 95% with the guard overridden (`usage-guard off`: not held): night with a lamp, nobody asleep.
                sky_at(pct=97, held=False, override=True)
                lit = page.evaluate("""() => ({ night: !!document.querySelector('.gview svg.scene.night'), lamp: !!document.querySelector('.gview svg .lamp'),
                  moon: !!document.querySelector('.gview svg .moon'), sun: !!document.querySelector('.gview svg .sun'), zz: document.querySelectorAll('.gview .zz').length })""")
                check(page, lit == {'night': True, 'lamp': True, 'moon': True, 'sun': False, 'zz': 0}, f'Sky: overridden past 95%, night with a lamp {lit}', failures)
                page.locator('.gview .hits [data-k="sky"]').first.dispatch_event('click')
                info = page.locator('.ginfo').inner_text()
                check(page, 'Weekly usage 97%' in info and 'Guard overridden' in info and 'lamp lit' in info, f'Sky: the moon\'s panel says the guard is overridden {info!r}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-lamp.png')
                # Held (the usage guard tripped): a banner on every tab; send buttons stay enabled.
                (repo / 'state/usage.json').write_text(json.dumps({'pct': 95, 'resets': 'Nov 26, 7am (Pacific/Auckland)', 'at': int(time.time()), 'held': True}))
                hb = []
                for where in ('#/list', '#/status'):
                    page.goto(base + where)
                    page.reload()
                    page.wait_for_selector('#held:not([hidden])')
                    hb.append(page.locator('#held').inner_text())
                check(page, all(t == 'Weekly usage at 95%: messages, answers and papers are saved and reach the agents after the reset (Nov 26, 7am).' for t in hb)
                      and page.locator('details.amsg button.primary').first.is_enabled(), f'Held: the banner on every tab, sending still on {hb}', failures)
                ag = page.locator('.agent', has_text='HIGH-paper').first
                ag.locator('details.amsg summary').click()
                ag.locator('details.amsg textarea').fill('urgent one')
                ag.locator('details.amsg input.urgent').check()
                jb = next(x['job'] for x in json.loads((repo / 'state/status.json').read_text())['agents'] if x['name'] == 'HIGH-paper')
                old = set((repo / 'messages' / jb).glob('*.json')) if (repo / 'messages' / jb).exists() else set()
                ag.locator('details.amsg button.primary').click()
                ag.locator('details.amsg .status', has_text='Sent').wait_for()
                new = [json.loads(f.read_text()) for f in set((repo / 'messages' / jb).glob('*.json')) - old]
                check(page, len(new) == 1 and new[0].get('urgent') is True and new[0]['text'] == 'urgent one',
                      f'Held: a message ticked Urgent is saved as urgent {new}', failures)
                # Night while held: z's from every cluster, bees still; an urgent message woke HIGH-paper (working), so its
                # z's stop and its bees fly. A woken session that is idle sleeps again (scene.test.js).
                (repo / 'state/usage.json').write_text(json.dumps({'pct': 95, 'resets': 'Nov 26, 7am (Pacific/Auckland)', 'at': int(time.time()),
                                                                   'held': True, 'woken': ['HIGH-paper']}))
                page.goto(base + '#/hive')
                page.reload()
                page.wait_for_selector('.gview svg.scene.night .zz')
                night = page.evaluate("""async () => {
                  const clusters = [...document.querySelectorAll('.gview .hive .hits g[data-k="cluster"]')].length;
                  const zz = [...document.querySelectorAll('.gview .zz')].map((g) => +g.dataset.c);
                  const pose = () => Object.fromEntries([...document.querySelectorAll('.gview .bee[data-c]')]
                    .map((g) => [`${g.dataset.c}.${g.dataset.a}`, g.getAttribute('transform')]));
                  const a = pose();
                  await new Promise((r) => setTimeout(r, 400));
                  const b = pose();
                  const moved = [...new Set(Object.keys(a).filter((k) => a[k] !== b[k]).map((k) => +k.split('.')[0]))];
                  const bees = [...new Set(Object.keys(a).map((k) => +k.split('.')[0]))];
                  return { clusters, zz, moved, bees, legend: [...document.querySelectorAll('.hlegend span')].some((x) => x.textContent.startsWith('Night')) };
                }""")
                awake = [i for i in range(night['clusters']) if i not in night['zz']]
                check(page, len(awake) == 1 and night['moved'] == awake and len(night['bees']) > 1 and night['legend'],
                      f'Night: z\'s from every cluster but the woken one, whose bees alone move {night}', failures)
                page.locator(f'.gview .hive .hits g[data-k="cluster"][data-i="{awake[0]}"] rect').last.dispatch_event('click')
                txt = page.locator('.hinfo').inner_text()
                check(page, 'HIGH-paper' in txt and 'Awake: woken by an urgent message' in txt, f'Night: the woken cluster is HIGH-paper, awake {txt[:120]!r}', failures)
                page.locator(f'.gview .hive .hits g[data-k="cluster"][data-i="{night["zz"][-1]}"] rect').last.dispatch_event('click')
                check(page, 'Asleep: the usage hold is on' in page.locator('.hinfo').inner_text(), 'Night: an asleep cluster says so', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-night.png')
                (repo / 'state/usage.json').write_text(json.dumps({'pct': 50, 'resets': 'x', 'at': int(time.time()), 'held': False}))
                page.reload()
                page.wait_for_timeout(500)
                page.goto(base + '#/status')
                page.wait_for_selector('details.amsg')
                page.wait_for_timeout(500)
                check(page, page.locator('#held').is_hidden() and page.locator('input.urgent').count() == 0,
                      'Held: no banner and no Urgent tick when not held', failures)
                page.goto(base + '#/hive')
                page.wait_for_selector('.gview .hive .hits [data-k="cluster"]')
                check(page, page.locator('.gview svg.scene.night, .gview .zz, .gview .bee[data-still]').count() == 0,
                      'Day again once the hold lifts: no night, no z\'s, no still bees', failures)
                sky_at(age_s=3 * 3600, pct=50, held=False)
                page.locator('.gview .hits [data-k="sky"]').dispatch_event('click')
                lab = page.locator('.ginfo .ausage').first.inner_text()
                check(page, page.locator('.gview svg .sunlabel').text_content() == '50%?' and lab.startswith('Weekly usage unknown (last 50%, 3 h ago)'),
                      f'Sky: a usage figure over 2 h old is a faded sun, "unknown" {lab!r}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-sun.png')
                (repo / 'state/usage.json').unlink()
                page.reload()
                page.wait_for_selector('.gview .hive .hits [data-k="cluster"]')
                # No usage guard (no state/usage.json): the sun is the /usage reading's "Week (all models)", 57%.
                page.locator('.gview .hits [data-k="sky"]').dispatch_event('click')
                lab = page.locator('.ginfo .skyinfo').inner_text()
                check(page, page.locator('.gview svg .sunlabel').text_content() == '57%' and lab.startswith('Weekly usage 57%')
                      and 'Guard not installed' in lab and 'Hold' not in lab,
                      f'Sky: with no usage guard, the sun is the Status tab\'s weekly figure {lab!r}', failures)
                # 57% is autumn: the panel says so, the meadow has fallen leaves, and the legend gives the seasons' bounds.
                autumn = page.evaluate("""() => !!document.querySelector('.gview svg [fill="#d2803a"]')""")
                legend = page.locator('.hlegend').inner_text()
                check(page, 'Season autumn (50–75% of the weekly limit)' in lab and autumn
                      and 'Seasons weekly usage too, in the meadow and the leaves: spring to 25%, summer to 50%, autumn to 75%, then winter' in legend,
                      f'Seasons: 57% is autumn, on the meadow, in the panel and the legend {autumn} {legend[-160:]!r}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-sun-noguard.png')
                page.keyboard.press('Escape')
                # It opens on the hive: every cluster, trail and flower inside the view, the view inside the screen.
                out = page.evaluate("""() => { scrollTo(0, 0);
                    const v = document.querySelector('.gview').getBoundingClientRect();
                    const bad = [...document.querySelectorAll('.gview .hive [data-k]')].map((n) => {
                      const r = n.getBoundingClientRect();
                      return [n.dataset.k, n.dataset.i, Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
                    }).filter(([, , l, t, r, b]) => l < v.left - 1 || t < v.top - 1 || r > v.right + 1 || b > v.bottom + 1);
                    if (v.bottom > innerHeight + 1) bad.push(['view', Math.round(v.bottom), innerHeight]);
                    return bad; }""")
                check(page, not out, f'Hive: every cluster and trail in the first view, the view on one screen {out}', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-scene-screen.png')
                # LOOP the queen is in the middle of the comb, sessions on both sides of her; the comb hangs under the bough
                # and over the meadow, where the flowers are.
                lay = page.evaluate(f"""() => {{
                    const box = (n) => {{ const r = n.getBoundingClientRect(); return {{ l: r.left, r: r.right, t: r.top, b: r.bottom }}; }};
                    const clusters = [...document.querySelectorAll('{F} .hits g[data-k="cluster"]')].map((g) => box(g.lastElementChild));
                    return {{ queen: clusters[0], others: clusters.slice(1), comb: box(document.querySelector('{F} .comb')),
                      flowers: [...document.querySelectorAll('{F} .flower')].map(box), queens: document.querySelectorAll('{F} .queen').length }}; }}""")
                q, comb = lay['queen'], lay['comb']
                check(page, lay['queens'] == 1 and any(o['r'] < q['l'] for o in lay['others']) and any(o['l'] > q['r'] for o in lay['others'])
                      and abs((q['l'] + q['r']) - (comb['l'] + comb['r'])) < 0.1 * (comb['r'] - comb['l']),
                      f'Hive: LOOP the queen in the middle of the comb, sessions either side {q} {comb}', failures)
                check(page, all(comb['l'] <= o['l'] and o['r'] <= comb['r'] and comb['t'] <= o['t'] and o['b'] <= comb['b'] for o in [q, *lay['others']])
                      and len(lay['flowers']) == 5 and all(fl['t'] > comb['b'] for fl in lay['flowers']),
                      f'Hive: every cluster on the comb, the flowers on the meadow below it {comb} {lay["flowers"][:1]}', failures)
                # The tree stands on the meadow to the comb's right.
                foot = page.evaluate("""() => {
                    const segs = [...document.querySelectorAll('.gview .tree .hits [data-k="branch"], .gview .tree .hits [data-k="seg"]')].map((n) => n.getBoundingClientRect());
                    const low = segs.reduce((a, r) => (r.bottom > a.bottom ? r : a));
                    const fl = [...document.querySelectorAll('.gview .hive .flower')].map((n) => n.getBoundingClientRect().bottom);
                    return { x: (low.left + low.right) / 2, y: low.bottom, ground: Math.max(...fl) }; }""")
                check(page, foot['x'] > comb['r'] + 0.05 * (comb['r'] - comb['l']) and abs(foot['y'] - foot['ground']) < 0.02 * (comb['b'] - comb['t']) + 1,
                      f'Scene: the trunk stands on the meadow, right of the comb {foot} {comb}', failures)
                glows = page.evaluate(f"[...document.querySelectorAll('{F} .glow')].map((c) => [c.dataset.role, c.getAttribute('fill')])")
                roles = {r: c for r, c in glows}
                check(page, roles.get('high') == '#e0482f' and roles.get('implement') == '#3f8fe0' and roles.get('low') == '#5fb04a' and 'med' not in roles,
                      f'Hive: cells lit in the role colour, none when stalled {roles}', failures)
                widths = page.evaluate(f"Object.fromEntries([...document.querySelectorAll('{F} .hits g[data-k=cluster]')].map((g) => [g.dataset.i, g.lastElementChild.getBoundingClientRect().width]))")
                names = page.evaluate(f"[...document.querySelectorAll('{F} text')].map((t) => t.textContent)")
                wd = {names[int(i)]: w for i, w in widths.items()}
                check(page, wd['HIGH-paper'] > wd['IMPLEMENT-app'] > wd['HIGH-session-a'] > wd['LOW-x'] > wd['MED-y'],
                      f'Hive: clusters sized by tokens since the weekly reset {wd}', failures)
                # Hover (tap on a phone) a cluster for its usage, the honey in it for its focus.
                hp = names.index('HIGH-paper')
                home = page.locator(f'{F} .hits g[data-k="cluster"][data-i="{hp}"] rect').last
                food = page.locator(f'{F} .hits [data-k="honey"][data-i="{hp}"]')
                if label == 'computer':
                    home.hover(position={'x': 2, 'y': 2}, force=True)
                else:
                    home.dispatch_event('click')
                info = page.locator('.hinfo').inner_text()
                check(page, 'HIGH-paper' in info and '25M tokens' in info and 'since the weekly reset' in info and 'cache reads' in info,
                      f'Hive: {"hovering" if label == "computer" else "tapping"} a cluster shows its usage {info!r}', failures)
                if label == 'computer':
                    food.hover(force=True)
                else:
                    food.dispatch_event('click')
                info = page.locator('.hinfo').inner_text()
                check(page, 'current focus' in info and 'HIGH-paper at work' in info,
                      f'Hive: {"hovering" if label == "computer" else "tapping"} the honey shows its focus {info!r}', failures)
                if shots:
                    page.locator('.hinfo').scroll_into_view_if_needed()
                    page.screenshot(path=f'{shots}/{label}-scene-focus.png')
                    page.evaluate('scrollTo(0, 0)')
                n_ants = page.locator(f'{F} .bee[data-c]').count()
                check(page, n_ants == 6 + 5 + 2 + 5, f'Hive: bees for the working sessions only ({n_ants})', failures)   # LOOP, HIGH, LOW, IMPLEMENT (large)
                check(page, page.locator(f'{F} [data-k="path"]').count() == 3 and page.locator(f'{F} .bee[data-p]').count() == 3 + 1 + 1
                      and page.locator(f'{F} .trail').count() == 3,
                      'Hive: a trail per pair that messaged, bees walking them', failures)
                page.locator(f'{F} [data-k="path"][data-i="0"]').dispatch_event('click')
                info = page.locator('.hinfo').inner_text()
                check(page, 'HIGH-paper ↔ LOOP' in info and 'fixture message 2' in info and '1 of 3' in info,
                      f'Hive: tapping a trail shows its latest message {info!r}', failures)
                if label == 'computer':
                    home.hover(position={'x': 2, 'y': 2}, force=True)
                    check(page, 'fixture message 2' in page.locator('.hinfo').inner_text(), 'Hive: a tapped trail stays while the mouse crosses other clusters', failures)
                page.locator('.hinfo button', has_text='older').click()
                check(page, 'fixture message 1' in page.locator('.hinfo').inner_text(), 'Hive: ◀ older', failures)
                page.locator('.hinfo button', has_text='newer').click()
                check(page, 'fixture message 2' in page.locator('.hinfo').inner_text(), 'Hive: newer ▶', failures)
                if shots:
                    page.locator('.hinfo').scroll_into_view_if_needed()
                    page.screenshot(path=f'{shots}/{label}-scene-path.png')
                    page.evaluate('scrollTo(0, 0)')
                # Tapping a cluster opens "Message <agent>" (the owner, 2026-11-24): the Status box, its send and its draft (shared
                # with Status by the agent's name). Zoom, pan and redraws keep it open with the text; send reaches that agent.
                ha = names.index('HIGH-session-a')
                ha_job = next(a['job'] for a in json.loads((repo / 'state/status.json').read_text())['agents'] if a['name'] == 'HIGH-session-a')
                page.locator(f'{F} .hits g[data-k="cluster"][data-i="{ha}"] rect').last.dispatch_event('click')
                mb = page.locator('.hinfo details.amsg[data-agent="HIGH-session-a"]')
                check(page, mb.count() == 1 and mb.get_attribute('open') is not None and 'Message HIGH-session-a' in mb.inner_text(),
                      'Hive: tapping a cluster opens a message box for that agent', failures)
                mb.locator('textarea').fill('from the tree')
                page.locator('.gzoom button', has_text='+').click()
                page.evaluate("""() => document.querySelector('.gview').dispatchEvent(new WheelEvent('wheel',
                    { deltaY: 120, shiftKey: true, bubbles: true, cancelable: true }))""")
                page.evaluate('window.LoopApp.route({ quiet: true })')
                page.wait_for_selector('.hinfo details.amsg[data-agent="HIGH-session-a"] textarea')
                mb = page.locator('.hinfo details.amsg[data-agent="HIGH-session-a"]')
                fits = page.evaluate("""() => { const r = document.querySelector('.hinfo details.amsg').getBoundingClientRect();
                    return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; }""")
                check(page, mb.get_attribute('open') is not None and mb.locator('textarea').input_value() == 'from the tree' and fits,
                      'Hive: the message box stays open with its text through zoom, pan and a redraw, and fits the screen', failures)
                if shots:
                    page.locator('.hinfo').scroll_into_view_if_needed()
                    page.screenshot(path=f'{shots}/{label}-scene-message.png')
                    page.evaluate('scrollTo(0, 0)')
                page.goto(base + '#/status')
                page.wait_for_selector('details.amsg[data-agent="HIGH-session-a"] textarea')
                check(page, page.locator('details.amsg[data-agent="HIGH-session-a"] textarea').input_value() == 'from the tree',
                      'Hive: the draft is shared with the Status tab', failures)
                page.goto(base + '#/hive')
                page.wait_for_selector('.hinfo details.amsg[data-agent="HIGH-session-a"] textarea')
                before_msgs = set((repo / 'messages' / ha_job).glob('*.json')) if (repo / 'messages' / ha_job).exists() else set()
                page.locator('.hinfo details.amsg button.primary').click()
                page.wait_for_selector('.hinfo details.amsg .status >> text=Sent')
                sent = [json.loads(f.read_text()) for f in set((repo / 'messages' / ha_job).glob('*.json')) - before_msgs]
                check(page, len(sent) == 1 and sent[0]['to'] == 'HIGH-session-a' and sent[0]['text'] == 'from the tree',
                      f'Hive: Send from the cluster delivers to that agent {sent}', failures)
                page.locator('.gview svg').first.dispatch_event('click')          # open ground: unpin
                page.locator('.gzoom button', has_text='Reset').click()
                # Each state has its own look: the blocked session capped with its bee sealed in, the stalled one dark, the
                # working ones neither.
                looks = page.evaluate(f"""() => Object.fromEntries([...document.querySelectorAll('{F} .cluster')].map((g, i) =>
                    [document.querySelectorAll('{F} text')[i].textContent, [g.classList[g.classList.length - 1], g.querySelectorAll('.caps').length,
                      g.querySelectorAll('.sealed').length, g.firstElementChild.getAttribute('fill')]]))""")
                check(page, looks['HIGH-session-a'][:3] == ['blocked', 1, 1] and looks['MED-y'] == ['quiet', 0, 0, '#3d3a36']
                      and all(looks[n][:3] == ['working', 0, 0] and looks[n][3] != '#3d3a36' for n in ('LOOP', 'HIGH-paper', 'LOW-x', 'IMPLEMENT-app')),
                      f'Hive: blocked is capped with its bee sealed in, stalled is dark, working is neither {looks}', failures)
                t0 = page.locator(f'{F} .bee').first.get_attribute('transform')
                page.wait_for_timeout(400)
                check(page, page.locator(f'{F} .bee').first.get_attribute('transform') != t0, 'Hive: the bees move', failures)
                # Zoom and pan. The page itself never zooms: the view takes Ctrl+wheel (a trackpad pinch) and two fingers.
                box = page.locator('.gview').bounding_box()
                wheel = lambda x, y: page.evaluate(f"""() => {{ const v = document.querySelector('.gview');
                    const ev = new WheelEvent('wheel', {{ deltaY: -200, ctrlKey: true, clientX: {x}, clientY: {y}, bubbles: true, cancelable: true }});
                    v.dispatchEvent(ev); return ev.defaultPrevented; }}""")
                # First zoom until the view is shorter than the scene: a view taller than the scene keeps its foot on the
                # meadow's ground, so a zoom there moves the view up and down by design.
                vh = vb()                                                                     # the opening view
                mid = lambda v: v[1] + v[3] / 2
                for _ in range(6):                     # until shorter than the scene: a zoom then keeps the centre still
                    a = vb()
                    wheel(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
                    if abs(mid(vb()) - mid(a)) < 0.3 or vb()[2] < 60:
                        break
                v0 = vb()
                cx, cy = box['x'] + box['width'] * 0.3, box['y'] + box['height'] * 0.8      # a point in the hive
                world = lambda v: (v[0] + (cx - box['x']) * v[2] / box['width'], v[1] + (cy - box['y']) * v[2] / box['width'])
                took = wheel(cx, cy)
                v1 = vb()
                w0, w1 = world(v0), world(v1)
                check(page, took and v1[2] < v0[2] * 0.8 and abs(w0[0] - w1[0]) < 0.3 and abs(w0[1] - w1[1]) < 0.3,
                      f'Scene: Ctrl+wheel zooms toward the pointer, not the page {v0} -> {v1}', failures)
                took = page.evaluate("""() => { const v = document.querySelector('.gview');
                    const ev = new WheelEvent('wheel', { deltaY: 120, shiftKey: true, bubbles: true, cancelable: true });
                    v.dispatchEvent(ev); return ev.defaultPrevented; }""")
                v2 = vb()
                check(page, took and v2[0] > v1[0] and v2[1] == v1[1] and v2[2] == v1[2], f'Scene: Shift+wheel pans sideways {v1} -> {v2}', failures)
                if label == 'computer':
                    before = page.locator('.hinfo').inner_text()
                    page.mouse.move(cx, cy)
                    page.mouse.down()
                    page.mouse.move(cx + 10, cy + 60, steps=4)
                    page.mouse.up()
                    v3 = vb()
                    check(page, v3[1] < v2[1] and v3[0] < v2[0], f'Scene: a mouse drag pans (down shows what is above) {v2} -> {v3}', failures)
                    check(page, page.locator('.hinfo').inner_text() == before, 'Scene: a drag is not a tap', failures)
                else:
                    # Two fingers spreading apart: the view zooms in about their midpoint and the page does not.
                    took = page.evaluate(f"""() => {{ const v = document.querySelector('.gview'), r = v.getBoundingClientRect();
                        const t = (id, x) => new Touch({{ identifier: id, target: v, clientX: r.left + x, clientY: r.top + 100 }});
                        let prevented = true;
                        for (const [type, d] of [['touchstart', 40], ['touchmove', 60], ['touchmove', 90]]) {{
                          const ev = new TouchEvent(type, {{ touches: [t(1, 150 - d), t(2, 150 + d)], bubbles: true, cancelable: true }});
                          v.dispatchEvent(ev); prevented = prevented && ev.defaultPrevented; }}
                        v.dispatchEvent(new TouchEvent('touchend', {{ touches: [], bubbles: true, cancelable: true }}));
                        return prevented; }}""")
                    v3 = vb()
                    check(page, took and v3[2] < v2[2] * 0.6, f'Scene: two fingers pinch-zoom the view, not the page {v2} -> {v3}', failures)
                page.locator('.gzoom button', has_text='Whole tree').click()
                vt = vb()
                check(page, vt[1] < v0[1], f'Scene: "Whole tree" frames the tree above the hive {v0} -> {vt}', failures)
                page.locator('.gzoom button', has_text='Reset').click()
                check(page, all(abs(a - b) < 0.05 for a, b in zip(vb(), vh)), f'Scene: Reset goes back to the hive {vb()}', failures)
                blocked = page.evaluate(f"[...document.querySelectorAll('{F} text')].findIndex((t) => t.textContent.startsWith('HIGH-session'))")
                page.locator(f'{F} [data-k="cluster"][data-i="{blocked}"]').dispatch_event('click')
                info = page.locator('.hinfo').inner_text()
                check(page, 'HIGH-session-a' in info and 'blocked' in info and 'Waiting on' in info, f'Hive: tap a blocked cluster {info!r}', failures)
                check(page, narrow(), 'Scene: no sideways scroll', failures)
                if shots:
                    page.screenshot(path=f'{shots}/{label}-scene.png', full_page=True)
                if label == 'computer':
                    check(page, not page.locator('#gside').is_visible(), 'Scene: no side panel (the tree is on the page)', failures)
                page.locator('.hinfo a', has_text='Q-0001').first.click()
                page.wait_for_selector('.item-head h2')
                check(page, 'Which step size' in page.locator('.item-head h2').inner_text(), 'Hive: the item it waits on opens', failures)
                # An answer typed only in the general box: no empty per-question rows; it answers a one-question item.
                out = loop(loop_bin, repo, 'post', 'question', 'Plain question for the general box?', '--from', 'HIGH-a')
                qid = re.search(r'Q-\d{4}', out).group(0)
                page.goto(base + f'#/item/{qid}')
                page.reload()
                page.wait_for_selector('.answer textarea')
                page.locator('.answer textarea').fill('Only the general box.')
                page.locator('.answer button.primary').click()
                page.wait_for_selector('.given')
                ans = [json.loads(f.read_text()) for f in sorted((repo / 'answers' / qid).glob('*.json'))]
                got = ans[-1].get('answers') if ans else None
                check(page, got == [{'question': 0, 'asked': 'Plain question for the general box?', 'choice': None, 'text': 'Only the general box.'}],
                      f'answer from the general box only: one row for the question, no empty rows {got}', failures)
                loop(loop_bin, repo, 'pull')
                check(page, json.loads((repo / 'items' / qid / 'item.json').read_text())['status'] == 'answered',
                      'answer from the general box counts as answered', failures)
                check_collab(page, ctx, base, loop_bin, repo, tmp_l, label, shots, failures)
                check(page, not errors, f'no console errors {errors}', failures)
                ctx.close()
                check_file_links(browser, base, repo, vp, label, failures)
                check_sending(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_about(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_section_comments(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_issues(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_priorities(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_themes(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_receipts(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_interactive_row(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_new_ledger(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_usage_stale(browser, base, loop_bin, tmp_l, vp, label, shots, failures)
                check_login(browser, base, loop_bin, tmp_l, vp, label, shots, failures)

            ctx = browser.new_context()
            page = ctx.new_page()
            page.goto(base)
            page.wait_for_selector('.settings')
            check(page, page.locator('.settings input').count() == 3, 'no token: sign-in shown', failures)
            browser.close()
        srv.shutdown()
    print(f'{len(failures)} failure(s)')
    return 1 if failures else 0


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--loop', required=True)
    ap.add_argument('--graph')
    ap.add_argument('--shots')
    a = ap.parse_args()
    if a.shots:
        os.makedirs(a.shots, exist_ok=True)
    sys.exit(run(Path(a.loop).resolve(), a.graph, a.shots))
