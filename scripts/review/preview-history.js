'use strict';
// Replaces the previews site's gh-pages history with one commit holding its current files.
// Every preview publish adds a commit of a full site build, so the history grows by
// hundreds of megabytes a week even after old previews are deleted. GitHub Pages only
// serves the latest commit, so nothing a reviewer sees changes.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const IDENTITY = {
  GIT_AUTHOR_NAME: 'github-actions[bot]',
  GIT_AUTHOR_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
  GIT_COMMITTER_NAME: 'github-actions[bot]',
  GIT_COMMITTER_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
};

function resetHistory(directory, branch = 'gh-pages', message = 'Reset preview history') {
  const cwd = path.resolve(directory);
  const git = (...args) =>
    execFileSync('git', args, { cwd, env: { ...process.env, ...IDENTITY }, stdio: ['ignore', 'pipe', 'inherit'] })
      .toString()
      .trim();
  const head = git('rev-parse', 'HEAD');
  const tree = git('rev-parse', 'HEAD^{tree}');
  const squashed = git('commit-tree', tree, '-m', message);
  // The lease makes the push fail, rather than drop a preview, if the publisher pushed
  // to gh-pages after this checkout. The next scheduled run tries again.
  git('push', `--force-with-lease=refs/heads/${branch}:${head}`, 'origin', `${squashed}:refs/heads/${branch}`);
  return { previous: head, current: squashed };
}

if (require.main === module) {
  try {
    const { previous, current } = resetHistory(process.argv[2] || '.');
    console.log(`gh-pages history reset: ${previous} -> ${current}`);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
module.exports = { resetHistory };
