const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildAliases } = require('../scripts/generateMediaAliases');
const { removeDuplicates, missingMedia } = require('../scripts/dedupBuildMedia');

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'media-dedup-'));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  return root;
}

test('later identical copies point at the earliest version; changed files are never shared', () => {
  const root = tree({
    'figures/a/manual/v1.0/one.png': 'same',
    'figures/a/manual/v1.1/one.png': 'same',
    'figures/a/manual/v1.10/one.png': 'same',
    'figures/a/manual/v1.9/one.png': 'same',
    'figures/a/manual/v1.0/two.png': 'old picture',
    'figures/a/manual/v1.1/two.png': 'new picture',
    'videos/a/manual/v1.1/clip.mp4': 'clip',
    'videos/a/manual/v1.0/clip.mp4': 'clip',
    'videos/a/manual/v1.0/clip-raw.mp4': 'clip',
  });
  const { aliases } = buildAliases(root);
  assert.deepEqual(aliases, {
    'figures/a/manual/v1.1/one.png': 'figures/a/manual/v1.0/one.png',
    'figures/a/manual/v1.9/one.png': 'figures/a/manual/v1.0/one.png',
    'figures/a/manual/v1.10/one.png': 'figures/a/manual/v1.0/one.png',
    'videos/a/manual/v1.1/clip.mp4': 'videos/a/manual/v1.0/clip.mp4',
  });
});

test('the build keeps the earliest copy, drops the rest, and catches pages pointing at a removed file', () => {
  const build = tree({
    'figures/a/v1.0/one.png': 'same',
    'figures/a/v1.1/one.png': 'same',
    'docs/a/v1.1/index.html': '<img src="/RMC-Software-Documentation/figures/a/v1.0/one.png"><video poster="/figures/a/v1.0/one.png#t=0.1">',
  });
  assert.deepEqual(removeDuplicates(build, { 'figures/a/v1.1/one.png': 'figures/a/v1.0/one.png' }), { removed: 1, bytes: 4 });
  assert.equal(fs.existsSync(path.join(build, 'figures/a/v1.0/one.png')), true);
  assert.equal(fs.existsSync(path.join(build, 'figures/a/v1.1/one.png')), false);
  assert.deepEqual(missingMedia(build), []);
  fs.writeFileSync(path.join(build, 'docs/a/v1.1/stale.html'), '<img src="/figures/a/v1.1/one.png">');
  assert.deepEqual(missingMedia(build), [{ page: path.join('docs', 'a', 'v1.1', 'stale.html'), url: '/figures/a/v1.1/one.png' }]);
});

test('the build check matches file names exactly, as GitHub Pages does', () => {
  const build = tree({ 'figures/a/v1.0/AP-1A.png': 'x', 'docs/a/index.html': '<img src="/figures/a/v1.0/AP-1a.png">' });
  assert.deepEqual(missingMedia(build), [{ page: path.join('docs', 'a', 'index.html'), url: '/figures/a/v1.0/AP-1a.png' }]);
});
