// Review previews hold only the document under review (see trimArtifact in
// scripts/review/preview.js), but the site's JavaScript still knows every page. Without
// this, following a link to another document inside a preview would show that page
// without its figures. Instead it opens the page on the live site.
//
// Only preview builds do anything: production has no preview-scope.json.
import siteConfig from '@generated/docusaurus.config';

let scope; // undefined until loaded; null when this build isn't a trimmed preview
function loadScope() {
  if (scope !== undefined) return Promise.resolve(scope);
  return fetch(`${siteConfig.baseUrl}preview-scope.json`)
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null)
    .then((value) => (scope = value));
}

export function onRouteUpdate({ location, previousLocation }) {
  if (!siteConfig.customFields?.isPreview || !previousLocation || location.pathname === previousLocation.pathname) return;
  const page = location.pathname.startsWith(siteConfig.baseUrl) ? location.pathname.slice(siteConfig.baseUrl.length) : null;
  if (!page?.startsWith('docs/')) return;
  loadScope().then((current) => {
    if (current?.document && !page.startsWith(`docs/${current.document}/`))
      window.location.replace(`${current.live}${page}${location.search}${location.hash}`);
  });
}
