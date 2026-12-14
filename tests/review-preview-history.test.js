const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { resetHistory } = require('../scripts/review/preview-history');

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { cwd, stdio: 'pipe' })
    .toString()
    .trim();

function previews() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-history-'));
  const remote = path.join(work, 'remote.git'),
    seed = path.join(work, 'seed');
  git(work, 'init', '-q', '--bare', '--initial-branch=gh-pages', remote);
  git(work, 'clone', '-q', remote, seed);
  for (const n of [1, 2, 3]) {
    fs.mkdirSync(path.join(seed, `pr-${n}`));
    fs.writeFileSync(path.join(seed, `pr-${n}`, 'index.html'), `preview ${n}`);
    git(seed, 'add', '--all');
    git(seed, 'commit', '-q', '-m', `Publish pr-${n}`);
  }
  git(seed, 'push', '-q', 'origin', 'gh-pages');
  const site = path.join(work, 'site');
  // The workflow checks out gh-pages with depth 1, so test against a shallow clone.
  git(work, 'clone', '-q', '--depth', '1', '--branch', 'gh-pages', `file://${remote.replace(/\\/g, '/')}`, site);
  return { work, remote, seed, site };
}

test('history reset leaves one commit with the same files', () => {
  const { work, remote, site } = previews();
  const before = git(remote, 'rev-parse', 'gh-pages^{tree}');
  const { previous, current } = resetHistory(site);
  assert.notEqual(previous, current);
  assert.equal(git(remote, 'rev-parse', 'gh-pages'), current);
  assert.equal(git(remote, 'rev-parse', 'gh-pages^{tree}'), before);
  assert.equal(git(remote, 'rev-list', '--count', 'gh-pages'), '1');
  fs.rmSync(work, { recursive: true, force: true });
});

test('history reset refuses to overwrite a preview published after checkout', () => {
  const { work, remote, seed, site } = previews();
  fs.writeFileSync(path.join(seed, 'pr-1', 'index.html'), 'republished');
  git(seed, 'commit', '-q', '-am', 'Publish pr-1 again');
  git(seed, 'push', '-q', 'origin', 'gh-pages');
  const published = git(remote, 'rev-parse', 'gh-pages');
  assert.throws(() => resetHistory(site), /Command failed: git push/);
  assert.equal(git(remote, 'rev-parse', 'gh-pages'), published);
  fs.rmSync(work, { recursive: true, force: true });
});
