import mediaAliases from '../mediaAliases';

// Returns the path to serve for a figure or video. When a later document version holds a
// byte-identical copy of an earlier version's file, the earlier copy is served and the
// later one is left out of the built site (see scripts/generateMediaAliases.js).
// Keeps a leading slash if the input had one.
export default function mediaPath(src) {
  if (!src) return src;
  const text = String(src);
  const hash = text.indexOf('#');
  const file = hash === -1 ? text : text.slice(0, hash);
  const suffix = hash === -1 ? '' : text.slice(hash);
  const slash = file.startsWith('/') ? '/' : '';
  // Some MDX writes figure paths with backslashes; browsers read them as forward slashes.
  const canonical = mediaAliases[file.replace(/\\/g, '/').replace(/^\//, '')];
  return canonical ? `${slash}${canonical}${suffix}` : text;
}
