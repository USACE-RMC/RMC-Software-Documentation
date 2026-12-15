const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { select, validateArtifact, cleanupList, forgetPreviews, cleanup, trimArtifact, notFoundPage } = require('../scripts/review/preview');
const { Controller } = require('../scripts/review/controller');
const { identity, synchronizeBuilds } = require('../scripts/review/builds');

const sha = 'a'.repeat(40);
test('preview selection rejects failed builds, obsolete revisions and wrong run identity', async () => {
  const store = { data: { prs: { 1: { previewOn: true }, 2: { previewOn: true }, 3: { previewOn: true } } } };
  const api = {
    root: '/repo',
    async request(method, p) {
      if (p.includes('/workflows/'))
        return {
          workflow_runs: [
            { id: 1, conclusion: 'failure', event: 'pull_request', head_sha: sha },
            { id: 2, conclusion: 'success', event: 'pull_request', head_sha: 'b'.repeat(40) },
            { id: 3, conclusion: 'success', event: 'workflow_dispatch', head_branch: 'untrusted' },
            { id: 4, conclusion: 'success', event: 'pull_request', head_sha: sha, pull_requests: [{ number: 2 }] },
          ],
        };
      if (p.includes('/artifacts')) return { artifacts: [{ id: 42, name: `preview-2-${sha}` }] };
      return { number: 2, state: 'open', head: { sha } };
    },
  };
  assert.deepEqual(await select(api, store, {}), { number: 2, sha, run: 4, artifact: 42, document: '' });
  store.data.prs[2].preview = { sha, stale: false };
  assert.equal(await select(api, store, {}), null);
});

test('artifact validation rejects Git metadata and incomplete sites', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-preview-'));
  try {
    assert.throws(() => validateArtifact(dir), /index.html/);
    fs.writeFileSync(path.join(dir, 'index.html'), 'site');
    validateArtifact(dir);
    fs.mkdirSync(path.join(dir, '.git'));
    assert.throws(() => validateArtifact(dir), /Unsafe/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cleanup keeps Director discussion preview until publication or cancellation', async () => {
  const api = {
    root: '/repo',
    async request() {
      return { state: 'closed' };
    },
  };
  const store = {
    data: {
      prs: {
        1: { number: 1, kind: 'content' },
        2: { number: 2, kind: 'director', session: 'active' },
        3: { number: 3, kind: 'director', session: 'done' },
        4: { number: 4, kind: 'director', session: 'cancelled' },
      },
      sessions: { active: { status: 'awaiting-publication' }, done: { status: 'published' }, cancelled: { status: 'cancelled' } },
    },
  };
  assert.deepEqual(await cleanupList(api, store), [1, 3, 4]);
});

test('review activation starts when requested, then ready requests deduplicate', async () => {
  const requests = [];
  const api = {
    root: '/repo',
    async request(method, p, body) {
      if (method === 'GET') return { state: 'open', user: { login: 'author' }, requested_reviewers: [] };
      requests.push(body);
    },
  };
  const store = { async save() {} };
  const state = { number: 1, kind: 'content', notifications: {}, stages: { lead: { reviewer: 'lead', round: 1, since: '2000-01-01T00:00:00Z' } } };
  const controller = new Controller(api, store);
  await controller.requestReview(state, 'lead', 'assignment-lead-1');
  assert.ok(state.stages.lead.activatedAt > '2000-01-01T00:00:00Z');
  assert.equal(state.stages.lead.since, state.stages.lead.activatedAt);
  await controller.requestReview(state, 'lead', 'assignment-lead-1');
  assert.equal(requests.length, 1);
  const before = state.stages.lead.since;
  await controller.requestReview(state, 'lead', `ready-lead-1-${sha}`);
  await controller.requestReview(state, 'lead', `ready-lead-1-${sha}`);
  assert.equal(requests.length, 2);
  assert.equal(state.stages.lead.since, before);
});

test('latest failed rerun blocks an earlier successful build without blocking other previews', async () => {
  const states = {
    1: { number: 1, previewOn: true, preview: { sha, stale: false } },
    2: { number: 2, previewOn: true },
    3: { number: 3, previewOn: true },
  };
  const store = { data: { prs: states }, async save() {} };
  const statuses = [];
  const api = {
    root: '/repo',
    async request(method, p, body) {
      if (method === 'POST') {
        statuses.push(body);
        return {};
      }
      if (p.includes('/workflows/'))
        return {
          workflow_runs: [
            { id: 1, event: 'pull_request', head_sha: sha, pull_requests: [{ number: 1 }], status: 'completed', conclusion: 'success' },
            { id: 2, event: 'pull_request', head_sha: sha, pull_requests: [{ number: 1 }], status: 'completed', conclusion: 'failure' },
            { id: 3, event: 'pull_request', head_sha: sha, pull_requests: [{ number: 2 }], status: 'completed', conclusion: 'success' },
            { id: 4, event: 'pull_request', head_sha: sha, pull_requests: [{ number: 3 }], status: 'completed', conclusion: 'success' },
          ],
        };
      if (p.includes('/artifacts')) {
        const run = Number(p.match(/runs\/(\d+)/)[1]);
        return { artifacts: [{ id: run + 10, name: `preview-${run - 1}-${sha}` }] };
      }
      return { state: 'open', head: { sha } };
    },
  };
  await synchronizeBuilds(api, store);
  assert.equal(states[1].preview.stale, true);
  assert.ok(statuses.some((s) => s.state === 'failure'));
  await synchronizeBuilds(api, store);
  assert.equal(statuses.length, 3);
  states[3].failedPreview = '4:14';
  assert.deepEqual(await select(api, store, {}), { number: 2, sha, run: 3, artifact: 13, document: '' });
});

test('dispatch build identity is bound to main and the exact requested PR revision', () => {
  const run = { event: 'workflow_dispatch', head_branch: 'main', display_title: `Validate PR #42 at ${sha}` };
  assert.deepEqual(identity(run), { number: 42, sha });
  assert.equal(identity({ ...run, head_branch: 'author-branch' }), null);
  assert.equal(identity({ ...run, display_title: 'Validate PR #42' }), null);
});

test('cleanup forgets removed previews so reopened PRs can republish without losing review history', () => {
  const state = { preview: { sha }, previewReady: true, stages: { peer: { status: 'approved' } }, history: ['approval'] };
  const other = { preview: { sha }, previewReady: true };
  const store = { data: { prs: { 1: state, 2: other } } };
  forgetPreviews(store, [1]);
  assert.equal(state.preview, undefined);
  assert.equal(state.previewReady, false);
  assert.equal(state.stages.peer.status, 'approved');
  assert.deepEqual(state.history, ['approval']);
  assert.equal(other.preview.sha, sha);
});

test('cleanup removes a preview too large for buffered git output and keeps the others', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-cleanup-'));
  const run = (cwd, ...args) => require('node:child_process').execFileSync('git', args, { cwd, stdio: 'ignore' });
  const remote = path.join(work, 'remote.git'),
    site = path.join(work, 'site');
  run(work, 'init', '--bare', '--initial-branch=gh-pages', remote);
  run(work, 'clone', remote, site);
  run(site, 'config', 'user.name', 'test');
  run(site, 'config', 'user.email', 'test@example.com');
  run(site, 'config', 'core.autocrlf', 'false');
  // About 1.5 MB of "delete mode" lines, past execFileSync's 1 MB default buffer.
  const dir = path.join(site, 'pr-1', 'assets', 'js');
  fs.mkdirSync(dir, { recursive: true });
  const stem = 'x'.repeat(90);
  for (let i = 0; i < 12000; i++) fs.writeFileSync(path.join(dir, `${stem}-${i}.js`), '');
  fs.mkdirSync(path.join(site, 'pr-2'));
  fs.writeFileSync(path.join(site, 'pr-2', 'index.html'), 'kept');
  run(site, 'add', '--all');
  run(site, 'commit', '-q', '-m', 'seed');
  run(site, 'push', '-q', 'origin', 'gh-pages');
  run(site, 'branch', '--set-upstream-to=origin/gh-pages');
  cleanup(site, [1]);
  const tree = require('node:child_process').execFileSync('git', ['ls-tree', '--name-only', 'gh-pages'], { cwd: remote }).toString().trim();
  assert.equal(tree, '404.html\npr-2');
  cleanup(site, [1]); // nothing left to remove: no empty commit, no error
  fs.rmSync(work, { recursive: true, force: true });
});

test('preview selection skips PRs whose preview is off and names the document to keep', async () => {
  const runs = [{ id: 7, conclusion: 'success', event: 'pull_request', head_sha: sha, pull_requests: [{ number: 5 }] }];
  const api = {
    root: '/repo',
    async request(method, p) {
      if (p.includes('/workflows/')) return { workflow_runs: runs };
      if (p.includes('/artifacts')) return { artifacts: [{ id: 9, name: `preview-5-${sha}` }] };
      return { number: 5, state: 'open', head: { sha } };
    },
  };
  const store = { data: { prs: { 5: { previewOn: false, previewDocument: 'a/manual' } } } };
  assert.equal(await select(api, store, {}), null);
  store.data.prs[5].previewOn = true;
  assert.deepEqual(await select(api, store, {}), { number: 5, sha, run: 7, artifact: 9, document: 'a/manual' });
});

test('cleanup removes an open PR preview once it is switched off', async () => {
  const api = { root: '/repo', request: async () => ({ state: 'open' }) };
  const store = {
    data: {
      prs: {
        1: { number: 1, kind: 'content', previewOn: false, preview: { sha } },
        2: { number: 2, kind: 'content', previewOn: false },
        3: { number: 3, kind: 'content', previewOn: true, preview: { sha } },
      },
      sessions: {},
    },
  };
  assert.deepEqual(await cleanupList(api, store), [1]);
});

test('a trimmed preview keeps the shell, its document and the media its pages link to', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-trim-'));
  const files = {
    'index.html': 'home',
    'assets/js/main.js': 'js',
    'desktop-applications/index.html': 'landing',
    'docs/a/manual/v1.0/intro/index.html': '<img src="/pr/figures/a/manual/v1.0/one.png"><img src="/pr/figures/c/shared/v1.0/logo.png">',
    'docs/a/manual/v1.1/intro/index.html': '<img src="/pr/figures\\a\\old\\v1.0\\x.png">',
    'docs/a/other/v1.0/intro/index.html': 'other',
    'docs/b/manual/v1.0/intro/index.html': 'other document',
    'figures/a/manual/v1.0/one.png': '1',
    'figures/a/manual/v1.0/unlinked.png': 'kept: same document',
    'figures/a/old/v1.0/x.png': 'linked with backslashes',
    'figures/c/shared/v1.0/logo.png': 'linked',
    'figures/b/manual/v1.0/two.png': 'removed',
    'videos/b/manual/v1.0/clip.mp4': 'removed',
    'source-documents/b/report.pdf': 'removed',
    'counters/a.json': '{}',
  };
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  try {
    trimArtifact(dir, 'a/manual');
    const kept = (name) => fs.existsSync(path.join(dir, name));
    for (const name of [
      'index.html',
      'assets/js/main.js',
      'desktop-applications/index.html',
      'docs/a/manual/v1.0/intro/index.html',
      'docs/a/manual/v1.1/intro/index.html',
      'figures/a/manual/v1.0/one.png',
      'figures/a/manual/v1.0/unlinked.png',
      'figures/a/old/v1.0/x.png',
      'figures/c/shared/v1.0/logo.png',
      'counters/a.json',
    ])
      assert.equal(kept(name), true, name);
    for (const name of ['docs/a/other', 'docs/b', 'figures/b/manual/v1.0/two.png', 'videos/b/manual/v1.0/clip.mp4', 'source-documents/b/report.pdf'])
      assert.equal(kept(name), false, name);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'preview-scope.json'), 'utf8')).document, 'a/manual');
    assert.throws(() => trimArtifact(dir, '../escape'), /Invalid document location/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the previews 404 page sends a missing preview page to the same page on the live site', () => {
  const script = notFoundPage().match(/<script>([\s\S]*?)<\/script>/)[1];
  const open = (pathname) => {
    let target = null;
    new Function('location', script)({ pathname, search: '?q', hash: '#h', replace: (url) => (target = url) });
    return target;
  };
  assert.equal(
    open('/RMC-Software-Documentation-Previews/pr-12/docs/b/manual/v1.0/intro/'),
    'https://usace-rmc.github.io/RMC-Software-Documentation/docs/b/manual/v1.0/intro/?q#h',
  );
  assert.equal(open('/RMC-Software-Documentation-Previews/unrelated'), null);
});
