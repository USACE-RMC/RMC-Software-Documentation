const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkFiles, checkBuild, LIMITS } = require('../scripts/checkMedia');

// A PNG header is enough for image-size to read the width.
function png(width, height = 100) {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4);
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr.writeUInt8(8, 16);
  ihdr.writeUInt8(6, 17);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr]);
}

function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-media-'));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(root, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    if (typeof content === 'number') {
      fs.writeFileSync(full, '');
      fs.truncateSync(full, content); // sparse file of that size
    } else fs.writeFileSync(full, content);
  }
  return root;
}

test('flags figures wider than 2400 px, and only figures', () => {
  const root = repo({
    'static/figures/a/manual/v1.0/wide.png': png(3328),
    'static/figures/a/manual/v1.0/ok.png': png(2400),
    'static/img/banner.png': png(4000),
  });
  const findings = checkFiles(['static/figures/a/manual/v1.0/wide.png', 'static/figures/a/manual/v1.0/ok.png', 'static/img/banner.png'], root);
  assert.deepEqual(
    findings.map((f) => [f.level, f.file]),
    [['error', 'static/figures/a/manual/v1.0/wide.png']],
  );
  assert.match(findings[0].message, /3328 px.*npm run cap-figures/);
});

test('flags Office lock files and files over 25 MB, warns on large videos', () => {
  const root = repo({
    'conversion-sources/a/~$report.docx': 'lock',
    'static/files/a/big.zip': 26 * 1024 * 1024,
    'static/videos/a/clip.mp4': 12 * 1024 * 1024,
    'static/videos/a/small.mp4': 2 * 1024 * 1024,
  });
  const findings = checkFiles(
    ['conversion-sources/a/~$report.docx', 'static/files/a/big.zip', 'static/videos/a/clip.mp4', 'static/videos/a/small.mp4'],
    root,
  );
  assert.deepEqual(
    findings.map((f) => [f.level, f.file]),
    [
      ['error', 'conversion-sources/a/~$report.docx'],
      ['error', 'static/files/a/big.zip'],
      ['warning', 'static/videos/a/clip.mp4'],
    ],
  );
});

test('ignores files the PR deleted', () => {
  assert.deepEqual(checkFiles(['static/figures/gone.png'], repo({})), []);
});

test('warns when the built site passes the warning size', () => {
  const root = repo({ 'build/index.html': 'x'.repeat(100) });
  const saved = LIMITS.buildBytes;
  try {
    LIMITS.buildBytes = 50;
    assert.equal(checkBuild(path.join(root, 'build'))[0].level, 'warning');
    LIMITS.buildBytes = 1000;
    assert.deepEqual(checkBuild(path.join(root, 'build')), []);
  } finally {
    LIMITS.buildBytes = saved;
  }
});
