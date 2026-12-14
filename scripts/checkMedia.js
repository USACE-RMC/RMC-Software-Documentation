/**
 * checkMedia.js
 *
 * Keeps media from pushing the site back toward GitHub's limits (1 GB per Pages site,
 * 100 MB per file). Run by CI on every PR; checks only the files the PR adds or changes,
 * so existing files never fail a PR they weren't part of.
 *
 * Errors (fail the check):
 *   - A figure under static/figures/ wider than 2400 px. Fix: npm run cap-figures -- <file>
 *   - Any file over 25 MB.
 *   - An Office lock file (~$name.docx and similar), which is never meant to be committed.
 * Warnings (shown on the PR, don't fail it):
 *   - A video over 10 MB. Check it went through npm run compress-video.
 *   - A built site (--build) over 900 MB.
 *
 * Usage:
 *   node scripts/checkMedia.js --files changed-files.txt   (one repo path per line)
 *   node scripts/checkMedia.js --base origin/main          (files changed since that ref)
 *   node scripts/checkMedia.js --build build                (built site size only)
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { imageSize } = require('image-size');

const MB = 1024 * 1024;
const LIMITS = {
  figureWidth: 2400,
  fileBytes: 25 * MB,
  videoBytes: 10 * MB,
  buildBytes: 900 * MB,
};
const FIGURE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm']);

const fmtMB = (bytes) => `${(bytes / MB).toFixed(1)} MB`;

// Returns [{ level: 'error' | 'warning', file, message }] for files that exist on disk.
function checkFiles(files, root = process.cwd()) {
  const findings = [];
  for (const file of files) {
    const full = path.join(root, file);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue; // deleted or renamed away
    const name = path.basename(file);
    const ext = path.extname(file).toLowerCase();
    const bytes = fs.statSync(full).size;

    if (name.startsWith('~$')) {
      findings.push({ level: 'error', file, message: 'Office lock file. Close the document and remove this file from the PR.' });
      continue;
    }
    if (bytes > LIMITS.fileBytes) {
      findings.push({ level: 'error', file, message: `${fmtMB(bytes)} is over the ${fmtMB(LIMITS.fileBytes)} limit for a single file.` });
    }
    if (file.startsWith('static/figures/') && FIGURE_EXTS.has(ext)) {
      let width = 0;
      try {
        width = imageSize(fs.readFileSync(full)).width || 0;
      } catch {
        // Not a readable image; nothing to check.
      }
      if (width > LIMITS.figureWidth) {
        findings.push({
          level: 'error',
          file,
          message: `${width} px wide, over the ${LIMITS.figureWidth} px figure limit. Run: npm run cap-figures -- "${file}"`,
        });
      }
    }
    if (VIDEO_EXTS.has(ext) && bytes > LIMITS.videoBytes && bytes <= LIMITS.fileBytes) {
      findings.push({
        level: 'warning',
        file,
        message: `${fmtMB(bytes)} video. Make sure it went through npm run compress-video.`,
      });
    }
  }
  return findings;
}

function directoryBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += directoryBytes(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}

function checkBuild(dir) {
  const bytes = directoryBytes(dir);
  const summary = `Built site is ${fmtMB(bytes)} (GitHub Pages limit: 1 GB).`;
  if (bytes > LIMITS.buildBytes)
    return [
      {
        level: 'warning',
        file: dir,
        message: `${summary} It is over the ${fmtMB(LIMITS.buildBytes)} warning level; reduce media before adding more.`,
      },
    ];
  console.log(summary);
  return [];
}

function changedSince(ref) {
  return execFileSync('git', ['diff', '--name-only', '--diff-filter=AMR', `${ref}...HEAD`], { encoding: 'utf8', maxBuffer: 1e8 })
    .split('\n')
    .filter(Boolean);
}

function report(findings) {
  const inCI = !!process.env.GITHUB_ACTIONS;
  for (const f of findings) {
    if (inCI) console.log(`::${f.level} file=${f.file}::${f.message}`);
    else console.log(`  ${f.level === 'error' ? '✗' : '!'}  ${f.file} — ${f.message}`);
  }
  const errors = findings.filter((f) => f.level === 'error').length;
  const warnings = findings.length - errors;
  console.log(`Media check: ${errors} error(s), ${warnings} warning(s).`);
  return errors;
}

function main() {
  const args = process.argv.slice(2);
  const option = (name) => {
    const i = args.indexOf(name);
    return i === -1 ? undefined : args[i + 1];
  };
  const findings = [];
  const listFile = option('--files'),
    base = option('--base'),
    build = option('--build');
  if (!listFile && !base && !build) {
    console.error('Usage: node scripts/checkMedia.js --files <list> | --base <ref> | --build <dir>');
    process.exit(2);
  }
  if (listFile) findings.push(...checkFiles(fs.readFileSync(listFile, 'utf8').split(/\r?\n/).filter(Boolean)));
  if (base) findings.push(...checkFiles(changedSince(base)));
  if (build) findings.push(...checkBuild(build));
  if (report(findings) > 0) process.exit(1);
}

if (require.main === module) main();
module.exports = { checkFiles, checkBuild, LIMITS };
