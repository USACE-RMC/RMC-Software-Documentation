import Head from '@docusaurus/Head';
import { useLocation } from '@docusaurus/router';
import useBaseUrl from '@docusaurus/useBaseUrl';
import { getUnlistedDocLocations } from '../docConfig';

const unlistedDocs = getUnlistedDocLocations();

/** Adds a robots noindex tag to every page of a doc flagged `unlisted: true` in docConfig.js. */
export default function UnlistedNoIndex() {
  const { pathname } = useLocation();
  const docsBase = useBaseUrl('docs/');
  if (!pathname.startsWith(docsBase)) return null;
  const docPath = pathname.slice(docsBase.length);
  const isUnlisted = unlistedDocs.some((loc) => docPath === loc || docPath.startsWith(loc + '/'));
  if (!isUnlisted) return null;
  return (
    <Head>
      <meta name="robots" content="noindex, nofollow" />
    </Head>
  );
}
