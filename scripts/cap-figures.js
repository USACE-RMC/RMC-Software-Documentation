/**
 * cap-figures.js
 *
 * Shrinks figures wider than 2400 px to 2400 px wide (height scaled to match), in place,
 * using the bundled ffmpeg (ffmpeg-static). The site never shows a figure wider than
 * about 1200 CSS px, so 2400 px still covers 2x high-DPI screens and the zoom view.
 * Narrower figures are left untouched.
 *
 * Usage:
 *   npm run cap-figures -- <file|glob|folder> [more...]
 *
 * Examples:
 *   npm run cap-figures -- static/figures/desktop-applications/lifesim/users-guide/v1.0
 *   npm run cap-figures -- "static/figures/**\/*.png"
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { globSync } = require('glob');
const { imageSize } = require('image-size');
const ffmpegPath = require('ffmpeg-static');

const MAX_WIDTH = 2400;
const EXTS = ['.png', '.jpg', '.jpeg'];

function resolveInputs(inputs) {
  const files = new Set();
  for (const input of inputs) {
    let matches;
    if (fs.existsSync(input) && fs.statSync(input).isDirectory())
      matches = globSync(`${input.replace(/\\/g, '/')}/**/*.{${EXTS.map((e) => e.slice(1)).join(',')}}`, { nodir: true, nocase: true });
    else if (/[*?[\]{}]/.test(input)) matches = globSync(input.replace(/\\/g, '/'), { nodir: true });
    else matches = fs.existsSync(input) ? [input] : [];
    for (const m of matches) if (EXTS.includes(path.extname(m).toLowerCase())) files.add(path.resolve(m));
  }
  return [...files];
}

// Returns the new width, or null if the file was already within the limit.
function capFigure(file, maxWidth = MAX_WIDTH) {
  const { width } = imageSize(fs.readFileSync(file));
  if (!width || width <= maxWidth) return null;
  const ext = path.extname(file).toLowerCase();
  const original = fs.statSync(file).size;
  const scale = `scale=${maxWidth}:-2:flags=lanczos`;
  const quality = ext === '.png' ? ['-compression_level', '9'] : ['-q:v', '2'];
  const encode = (filter, out) => {
    const result = spawnSync(
      ffmpegPath,
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-filter_complex', filter, ...quality, '-frames:v', '1', out],
      {
        stdio: ['ignore', 'ignore', 'pipe'],
      },
    );
    if (result.status !== 0) throw Error(`ffmpeg failed on ${file}: ${String(result.stderr).trim()}`);
    return out;
  };
  const tmp = (n) => path.join(os.tmpdir(), `cap-figure-${process.pid}-${n}${ext}`);
  const candidates = [encode(scale, tmp(1))];
  // Resampling a flat diagram or screenshot adds in-between colors that PNG compresses
  // poorly, so the full-color result can be larger than the original. Then also try a
  // 256-color version (no dithering, so edges stay clean) and keep whichever is smaller.
  if (ext === '.png' && fs.statSync(candidates[0]).size > original)
    candidates.push(encode(`${scale},split[a][b];[a]palettegen=max_colors=256:reserve_transparent=1[p];[b][p]paletteuse=dither=none`, tmp(2)));
  const best = candidates.reduce((a, b) => (fs.statSync(b).size < fs.statSync(a).size ? b : a));
  fs.copyFileSync(best, file);
  for (const c of candidates) fs.rmSync(c);
  return maxWidth;
}

function main() {
  const inputs = process.argv.slice(2);
  if (!inputs.length) {
    console.error('Usage: npm run cap-figures -- <file|glob|folder> [more...]');
    process.exit(2);
  }
  const files = resolveInputs(inputs);
  let capped = 0,
    saved = 0;
  for (const file of files) {
    const before = fs.statSync(file).size;
    const { width } = imageSize(fs.readFileSync(file));
    if (!capFigure(file)) continue;
    const after = fs.statSync(file).size;
    capped++;
    saved += before - after;
    console.log(
      `  ✓  ${path.relative(process.cwd(), file)} — ${width} → ${MAX_WIDTH} px, ${(before / 1048576).toFixed(2)} → ${(after / 1048576).toFixed(2)} MB`,
    );
  }
  console.log(`\n  ${capped} of ${files.length} figure(s) capped at ${MAX_WIDTH} px, ${(saved / 1048576).toFixed(1)} MB saved.\n`);
}

if (require.main === module) main();
module.exports = { capFigure, MAX_WIDTH };
