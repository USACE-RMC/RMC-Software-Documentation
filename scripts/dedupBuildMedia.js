/**
 * dedupBuildMedia.js
 *
 * Runs after docusaurus build. Removes the duplicate figures and videos listed in
 * src/mediaAliases.js from the built site (the components serve the earlier identical
 * copy instead), then checks every page: if any figure or video URL in the built HTML
 * points at a file that isn't in the build, it fails, so a missed reference can never
 * publish a broken image.
 *
 * Usage: node scripts/dedupBuildMedia.js [buildDir]
 */
const fs = require('fs');
const path = require('path');

// Some MDX writes figure paths with backslashes; browsers read them as forward slashes.
const MEDIA_URL = /(?:src|poster|href|data-src)="([^"]*?[\\/](?:figures|videos)[\\/][^"#?]+)/g;

function walk(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, results);
    else if (entry.name.endsWith('.html')) results.push(full);
  }
  return results;
}

function removeDuplicates(buildDir, aliases) {
  let removed = 0,
    bytes = 0;
  for (const duplicate of Object.keys(aliases)) {
    const file = path.join(buildDir, duplicate);
    if (!fs.existsSync(file)) continue;
    bytes += fs.statSync(file).size;
    fs.rmSync(file);
    removed++;
  }
  return { removed, bytes };
}

function allFiles(dir, results = new Set(), root = dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) allFiles(full, results, root);
    else results.add(path.relative(root, full).replace(/\\/g, '/'));
  }
  return results;
}

// Returns [{ page, url }] for media URLs in the built HTML whose file is missing. The
// comparison is case-sensitive, like GitHub Pages, even on Windows or macOS where the
// file system would match AP-1a.png to AP-1A.png.
function missingMedia(buildDir) {
  const missing = [];
  const files = allFiles(buildDir);
  for (const page of walk(buildDir)) {
    const html = fs.readFileSync(page, 'utf8');
    for (const [, url] of html.matchAll(MEDIA_URL)) {
      if (/^[a-z]+:\/\//i.test(url) && !url.includes('github.io')) continue; // another site
      const at = url.replace(/\\/g, '/').search(/\/(?:figures|videos)\//);
      let rel;
      try {
        rel = decodeURIComponent(url.replace(/\\/g, '/').slice(at + 1));
      } catch {
        rel = url.replace(/\\/g, '/').slice(at + 1);
      }
      if (!files.has(rel)) missing.push({ page: path.relative(buildDir, page), url });
    }
  }
  return missing;
}

if (require.main === module) {
  const buildDir = path.resolve(process.argv[2] || 'build');
  const aliases = require('../src/mediaAliases.js');
  const { removed, bytes } = removeDuplicates(buildDir, aliases);
  console.log(`✅ Removed ${removed} duplicate media file(s) from the build (${(bytes / 1048576).toFixed(1)} MB).`);
  const missing = missingMedia(buildDir);
  if (missing.length) {
    for (const m of missing.slice(0, 50)) console.error(`  ✗  ${m.page} → ${m.url}`);
    console.error(`❌ ${missing.length} figure or video URL(s) in the built site point at a missing file.`);
    process.exit(1);
  }
  console.log('✅ Every figure and video URL in the built pages resolves.');
}

module.exports = { removeDuplicates, missingMedia };
