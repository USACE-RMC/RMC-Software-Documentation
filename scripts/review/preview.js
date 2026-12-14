'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { GitHub, Store } = require('./github');
const { Controller, shouldRetainPreview } = require('./controller');
const { latestBuilds, artifactFor } = require('./builds');
const { validLocation } = require('./documents');
function validateArtifact(directory) {
  const root = path.resolve(directory);
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (fs.lstatSync(full).isSymbolicLink() || entry.name === '.git' || entry.name === '.github') throw Error('Unsafe preview artifact path');
      if (entry.isDirectory()) walk(full);
    }
  }
  walk(root);
  if (!fs.existsSync(path.join(root, 'index.html'))) throw Error('Preview artifact has no index.html');
}
const PREVIEWS_URL = 'https://usace-rmc.github.io/RMC-Software-Documentation-Previews/';
const LIVE_URL = 'https://usace-rmc.github.io/RMC-Software-Documentation/';
// Folders whose files belong to one document each. A preview keeps only its own
// document's files here, plus any figure or video its pages show from elsewhere (for
// example one shared with an earlier version). Download links to other files go to the
// live site through the 404 page.
const MEDIA_ROOTS = ['figures', 'videos', 'files', 'downloads', 'source-documents'];
const MEDIA_URL = /(?:src|poster|data-src)="([^"]*?[\\/](?:figures|videos)[\\/][^"#?]+)/g;

function walkFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, results);
    else results.push(full);
  }
  return results;
}
// Cuts a full site build down to the site shell plus one document, so each preview
// holds about 45 MB instead of the whole site. Links to other documents go to the
// live site (see notFoundPage and src/clientModules/previewScope.js).
function trimArtifact(directory, document) {
  const root = path.resolve(directory);
  const docRoute = `docs/${validLocation(document)}`;
  const rel = (full) => path.relative(root, full).replace(/\\/g, '/');
  // Keep the route's own folder and the folders above it; drop every other document.
  (function prune(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name),
        r = rel(full);
      if (r === docRoute || r.startsWith(`${docRoute}/`)) continue;
      if (docRoute.startsWith(`${r}/`)) prune(full);
      else fs.rmSync(full, { recursive: true, force: true });
    }
  })(path.join(root, 'docs'));
  const pages = walkFiles(root).filter((f) => f.endsWith('.html'));
  const linked = new Set();
  for (const page of pages)
    for (const [, url] of fs.readFileSync(page, 'utf8').matchAll(MEDIA_URL)) {
      const clean = url.replace(/\\/g, '/');
      const at = clean.search(/\/(?:figures|videos)\//);
      try {
        linked.add(decodeURIComponent(clean.slice(at + 1)));
      } catch {
        linked.add(clean.slice(at + 1));
      }
    }
  let removed = 0;
  for (const media of MEDIA_ROOTS) {
    const dir = path.join(root, media);
    if (!fs.existsSync(dir)) continue;
    for (const file of walkFiles(dir)) {
      const r = rel(file);
      if (r.startsWith(`${media}/${document}/`) || linked.has(r)) continue;
      fs.rmSync(file);
      removed++;
    }
  }
  fs.writeFileSync(path.join(root, 'preview-scope.json'), JSON.stringify({ document, live: LIVE_URL }));
  return { removed };
}
// Served by GitHub Pages for any path missing from the previews site. A preview holds
// only its own document, so a link to another page goes to that page on the live site.
function notFoundPage() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Opening the live site</title>
<script>
  var m = location.pathname.match(/^\\/RMC-Software-Documentation-Previews\\/pr-\\d+\\/(.*)$/);
  if (m) location.replace(${JSON.stringify(LIVE_URL)} + m[1] + location.search + location.hash);
</script>
</head>
<body>
<p>This page isn't part of a review preview. <a href="${LIVE_URL}">Open the live RMC Software Documentation site</a>.</p>
</body>
</html>
`;
}
async function select(api, store, event) {
  // Reconcile all latest successful runs as well as this event. GitHub may coalesce
  // pending concurrency runs, so an individual webhook is not the source of truth.
  for (const build of await latestBuilds(api)) {
    const { number: n, sha, run } = build;
    const state = store.data.prs[n];
    if (!state) continue; // controller initializes only legitimate PRs
    if (state.preview?.sha === sha && !state.preview.stale) continue;
    if (state.cancelled) continue;
    if (!state.previewOn) continue; // preview switched off, or the PR changes no document
    const pr = await api.request('GET', `${api.root}/pulls/${n}`);
    if (pr.state !== 'open' || pr.head.sha !== sha) continue;
    const a = await artifactFor(api, build);
    if (!a) continue;
    if (state.failedPreview === `${run.id}:${a.id}`) continue;
    return { number: n, sha, run: run.id, artifact: a.id, document: state.previewDocument || '' };
  }
  return null;
}
async function record(api, store, number, sha, result, run, artifact) {
  if (!number) return;
  const state = store.data.prs[number];
  if (!state) return;
  const pr = await api.request('GET', `${api.root}/pulls/${number}`);
  if (pr.head.sha !== sha || state.cancelled) return;
  if (result === 'success') {
    state.preview = { sha, url: `https://usace-rmc.github.io/RMC-Software-Documentation-Previews/pr-${number}/`, stale: false };
    state.previewReady = true;
    delete state.failedPreview;
  } else {
    state.failedPreview = `${run}:${artifact}`;
    if (state.preview) state.preview.stale = true;
  }
  await store.save();
  await new Controller(api, store).reconcile();
  // A concurrency group can coalesce events. Drain remaining successful builds
  // through a fresh dispatch rather than relying on another author action.
  if (await select(api, store, {})) await api.request('POST', `${api.root}/actions/workflows/pr-preview.yml/dispatches`, { ref: 'main' });
}
async function cleanupList(api, store) {
  const numbers = [];
  for (const state of Object.values(store.data.prs)) {
    const pr = await api.request('GET', `${api.root}/pulls/${state.number}`);
    const session = store.data.sessions[state.session];
    if (state.kind === 'director' ? !shouldRetainPreview(state, session) : pr.state === 'closed') numbers.push(state.number);
    else if (state.previewOn === false && state.preview) numbers.push(state.number); // preview switched off
  }
  return numbers;
}
function forgetPreviews(store, numbers) {
  for (const number of numbers) {
    const state = store.data.prs[number];
    if (!state) continue;
    delete state.preview;
    delete state.failedPreview;
    state.previewReady = false;
  }
}
function cleanup(directory, numbers) {
  const root = path.resolve(directory);
  for (const number of numbers) {
    if (!Number.isSafeInteger(number) || number < 1) throw Error('Invalid preview number');
    const target = path.resolve(root, `pr-${number}`);
    if (path.dirname(target) !== root) throw Error('Unsafe cleanup target');
    fs.rmSync(target, { recursive: true, force: true });
  }
  const notFound = path.join(root, '404.html');
  if (!fs.existsSync(notFound) || fs.readFileSync(notFound, 'utf8') !== notFoundPage()) fs.writeFileSync(notFound, notFoundPage());
  // Removing a preview stages tens of thousands of deletions. Git's output is passed
  // straight through instead of buffered, which overflowed (ENOBUFS) on large previews.
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  git('add', '--all');
  const staged = spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: root, stdio: 'ignore' });
  if (staged.status === 0) return;
  if (staged.status !== 1) throw Error('Could not check staged preview deletions');
  git(
    '-c',
    'user.name=github-actions[bot]',
    '-c',
    'user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit',
    '-m',
    'Clean up completed review previews',
  );
  // Publishing can advance gh-pages while cleanup runs; replay only our deletions.
  git('pull', '--rebase');
  git('push');
}
async function main() {
  const mode = process.argv[2];
  if (mode === 'validate') return validateArtifact(process.argv[3]);
  if (mode === 'trim') {
    if (!process.argv[4]) return; // no single document: publish the full build
    const { removed } = trimArtifact(process.argv[3], process.argv[4]);
    return console.log(`Preview trimmed to ${process.argv[4]} (${removed} media files from other documents removed)`);
  }
  if (mode === 'cleanup') return cleanup(process.argv[3], JSON.parse(fs.readFileSync('preview-cleanup.json', 'utf8')));
  const api = new GitHub({ token: process.env.REVIEW_TOKEN || process.env.GITHUB_TOKEN, repository: process.env.GITHUB_REPOSITORY }),
    store = new Store(api);
  await store.read();
  if (mode === 'cleanup-record') {
    forgetPreviews(store, JSON.parse(fs.readFileSync('preview-cleanup.json', 'utf8')));
    await store.save();
    await new Controller(api, store).reconcile();
    if (await select(api, store, {})) await api.request('POST', `${api.root}/actions/workflows/pr-preview.yml/dispatches`, { ref: 'main' });
    return;
  }
  if (mode === 'cleanup-list') {
    fs.writeFileSync('preview-cleanup.json', JSON.stringify(await cleanupList(api, store)));
    return;
  }
  if (mode === 'record')
    return record(
      api,
      store,
      Number(process.env.PREVIEW_NUMBER),
      process.env.PREVIEW_SHA,
      process.env.PREVIEW_RESULT,
      process.env.PREVIEW_RUN,
      process.env.PREVIEW_ARTIFACT,
    );
  if (mode === 'select') {
    const chosen = await select(api, store, {});
    if (chosen) for (const [key, value] of Object.entries(chosen)) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
    return;
  }
  throw Error('Unknown preview operation');
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
module.exports = { validateArtifact, select, record, cleanupList, cleanup, forgetPreviews, trimArtifact, notFoundPage, PREVIEWS_URL };
