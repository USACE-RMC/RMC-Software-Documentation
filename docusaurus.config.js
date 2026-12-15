import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import path from 'path';
import { createRequire } from 'module';

// Load the CommonJS docConfig for the prod-mode exclude list. The docs plugin
// is happy with glob patterns; we expand each inactive doc_location to a
// "**/*" glob so every nested MDX under it is excluded from the build.
const require = createRequire(import.meta.url);
const { getInactiveDocLocations, getUnlistedDocLocations } = require('./src/docConfig');
const inactiveDocExcludes = process.env.DOCS_MODE === 'prod' ? getInactiveDocLocations().map((loc) => `${loc}/**`) : [];

const siteBaseUrl = process.env.DOCUSAURUS_BASE_URL || '/RMC-Software-Documentation/';
const unlistedSitemapIgnores = getUnlistedDocLocations().map((loc) => `${siteBaseUrl}docs/${loc}/**`);

// Setting `exclude` replaces Docusaurus's default list, so it is restated here to keep
// underscore-prefixed partials and authoring notes (e.g. `_input-needed.md`) unpublished.
const docusaurusDefaultDocExcludes = ['**/_*.{js,jsx,ts,tsx,md,mdx}', '**/_*/**', '**/*.test.{js,jsx,ts,tsx}', '**/__tests__/**'];

// Normalize the drive letter to uppercase on Windows to prevent webpack
// "modules with names that only differ in casing" warnings.
function normalizeDriveLetter(p) {
  if (process.platform === 'win32' && /^[a-z]:/.test(p)) {
    return p.charAt(0).toUpperCase() + p.slice(1);
  }
  return p;
}

// Tailwind custom plugin
const tailwindPlugin = async function tailwindPlugin(context, options) {
  return {
    name: 'docusaurus-tailwindcss',
    configurePostCss(postcssOptions) {
      postcssOptions.plugins.push(require('tailwindcss'));
      postcssOptions.plugins.push(require('autoprefixer'));
      return postcssOptions;
    },
  };
};

// Plugin to normalize Windows drive letter casing in webpack resolution
const normalizePathsPlugin = async function normalizePathsPlugin() {
  return {
    name: 'normalize-windows-paths',
    configureWebpack(config) {
      return {
        resolve: {
          modules: (config.resolve?.modules || ['node_modules']).map(normalizeDriveLetter),
        },
        resolveLoader: {
          modules: (config.resolveLoader?.modules || ['node_modules']).map(normalizeDriveLetter),
        },
        context: normalizeDriveLetter(config.context || process.cwd()),
      };
    },
  };
};

export default {
  title: 'RMC Software Documentation',
  tagline: 'Documentation for RMC Software Packages',
  onBrokenAnchors: 'warn',
  url: process.env.DOCUSAURUS_URL || 'https://USACE-RMC.github.io',
  baseUrl: siteBaseUrl,
  customFields: {
    isPreview: process.env.DOCUSAURUS_IS_PREVIEW === 'true',
  },
  favicon: 'img/USACE.png',
  organizationName: 'USACE-RMC', // Your GitHub organization or username
  projectName: 'RMC-Software-Documentation', // Your project name, make sure this matches your GitHub repo name

  clientModules: [
    normalizeDriveLetter(require.resolve('./src/clientModules/gtagPolyfill.js')),
    normalizeDriveLetter(require.resolve('./src/clientModules/analyticsEvents.js')),
    normalizeDriveLetter(require.resolve('./src/clientModules/scrollToAnchor.js')),
    normalizeDriveLetter(require.resolve('./src/clientModules/tableScrollCue.js')),
    normalizeDriveLetter(require.resolve('./src/clientModules/tooltip.js')),
    normalizeDriveLetter(require.resolve('./src/clientModules/previewScope.js')),
  ],

  presets: [
    [
      '@docusaurus/preset-classic',
      {
        docs: {
          sidebarPath: normalizeDriveLetter(require.resolve('./sidebars.js')),
          showLastUpdateTime: true,
          remarkPlugins: [remarkMath, remarkGfm],
          rehypePlugins: [rehypeKatex],
          breadcrumbs: true,
          exclude: [...docusaurusDefaultDocExcludes, ...inactiveDocExcludes],
        },
        // No blog on this site. Without an explicit `false`, preset-classic
        // enables the blog plugin on defaults; Docusaurus 3.10+ then emits an
        // empty /blog/ listing page and adds it to sitemap.xml.
        blog: false,
        sitemap: {
          ignorePatterns: unlistedSitemapIgnores,
        },
        theme: {
          customCss: normalizeDriveLetter(require.resolve('./src/css/custom.css')),
        },
      },
    ],
  ],

  themes: ['@docusaurus/theme-live-codeblock'],

  stylesheets: [
    {
      href: 'https://cdn.jsdelivr.net/npm/katex@0.13.24/dist/katex.min.css',
      type: 'text/css',
      integrity: 'sha384-odtC+0UGzzFL/6PNoE8rX/SPcQDXBJ+uRepguP4QkPCm2LBxH3FA3y+fKSiJ+AmM',
      crossorigin: 'anonymous',
    },
  ],

  plugins: [
    // Google Analytics plugin — production builds only.
    // Preview builds set DOCUSAURUS_IS_PREVIEW=true so they don't pollute
    // the production GA property with pr-preview page views.
    ...(process.env.DOCUSAURUS_IS_PREVIEW === 'true'
      ? []
      : [
          [
            '@docusaurus/plugin-google-gtag',
            {
              trackingID: 'G-LB2BWWGDTB',
              anonymizeIP: true,
            },
          ],
        ]),

    // TailwindCSS as a custom plugin
    tailwindPlugin,

    // Normalize Windows drive letter casing to suppress webpack warnings
    normalizePathsPlugin,
  ],

  themeConfig: {
    colorMode: {
      defaultMode: 'light',
      disableSwitch: false,
      respectPrefersColorScheme: false,
    },
    navbar: {
      title: 'RMC Software Documentation',
      logo: {
        alt: 'RMC Logo',
        src: 'img/USACE.png',
      },
      items: [],
    },
    footer: {
      style: 'light',
      links: [
        {
          label: 'RMC Home',
          to: 'https://www.rmc.usace.army.mil/',
        },
        {
          label: 'RMC Training',
          to: 'https://www.rmc.usace.army.mil/Training/',
        },
        {
          label: 'RMC Software',
          to: 'https://www.rmc.usace.army.mil/Software/',
        },
        {
          label: 'RMC Library',
          to: 'https://www.rmc.usace.army.mil/Library/',
        },
      ],
    },
    docs: {
      sidebar: {
        hideable: false,
        autoCollapseCategories: false,
      },
    },
    googleFonts: {
      families: ['Roboto:400,500,700', 'sans-serif'],
    },
    algolia: {
      appId: '5IPYQGAW1I',
      apiKey: '797fecb09f4d22f8050f47976027c58c',
      indexName: 'usace-rmcio',
    },
  },
};
