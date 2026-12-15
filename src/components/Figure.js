import useBaseUrl from '@docusaurus/useBaseUrl';
import mediaPath from '../utils/mediaPath';
import useBrokenLinks from '@docusaurus/useBrokenLinks';
import { useEffect, useState } from 'react';
import { useReportId } from '../contexts/ReportIdContext'; // Import the context hook to retrieve the reportId
import imageDimensions from '../imageDimensions';
import ZoomableImage from './ZoomableImage';
import '../css/custom.css';

const Figure = ({ figKey, src, alt, caption, width = '80%', background = 'filled', id, zoom = true }) => {
  const [figInfo, setFigInfo] = useState(null);
  const reportId = useReportId(); // Get the reportId from the context
  const imgUrl = useBaseUrl(mediaPath(src));
  const countersBase = useBaseUrl('counters/');

  // If id is not passed, fall back to figKey
  const figureId = id || figKey;

  // Register the anchor so Docusaurus's broken-anchor check can see it.
  // Docusaurus only collects anchors from Heading and Link; ids rendered by
  // custom components are invisible to it without this call.
  useBrokenLinks().collectAnchor(figureId);

  // Look up intrinsic dimensions from build-time manifest (prevents layout shift)
  const normalizedSrc = src.replace(/^\//, '');
  const dims = imageDimensions[normalizedSrc];

  useEffect(() => {
    if (!reportId) return; // If reportId is not available, don't fetch

    const jsonPath = `${countersBase}${reportId}.json`;

    const loadCounters = async () => {
      try {
        const response = await fetch(jsonPath);
        if (!response.ok) throw new Error(`Failed to load ${jsonPath}`);

        const data = await response.json();

        // Now, find the figure using the figKey in the JSON data
        let foundFig = null;
        if (data?.figures?.[figKey]) {
          foundFig = data.figures[figKey];
        }

        if (foundFig) {
          setFigInfo(foundFig);
        } else {
          console.warn(`Figure key "${figKey}" not found in ${jsonPath}`);
        }
      } catch (error) {
        console.error('Error loading counters:', error);
      }
    };

    loadCounters();
  }, [reportId, figKey, countersBase]);

  const imgBgClass = background === 'transparent' ? '' : 'bg-surface-page dark:bg-white';
  const figureLabel = figInfo ? `Figure ${figInfo.figNumber}` : 'Figure';

  return (
    <figure id={figureId} className="my-[1em] ml-0 mr-auto w-full justify-items-start border-y border-border-color py-5">
      <ZoomableImage
        src={imgUrl}
        alt={alt}
        className={`block h-auto ${imgBgClass}`}
        style={{ maxWidth: width }}
        width={dims?.width}
        height={dims?.height}
        caption={`${figureLabel}: ${caption}`}
        enabled={zoom}
      />
      <figcaption className="mt-[1em] max-w-full text-left font-usace text-caption italic text-gray-500 dark:text-gray-400">
        {figureLabel}: {caption}
      </figcaption>
    </figure>
  );
};

export default Figure;
