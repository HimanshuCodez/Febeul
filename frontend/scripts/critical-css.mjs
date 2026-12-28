import postcss from 'postcss';

const startupClasses = new Set(`w-full bg-black bg-white bg-[#f9aeaf] text-white text-gray-700 border-t border-b border-white max-w-7xl mx-auto px-4 py-2 p-2 flex flex-1 flex-shrink-0 items-center justify-between justify-center justify-end justify-around gap-1 gap-3 md:gap-5 hidden md:flex h-12 h-14 w-auto mobile-only storefront-initial-home storefront-initial-hero`.split(/\s+/));

export function criticalStorefrontCss(css) {
  const root = postcss.parse(css);
  root.walkRules(rule => {
    const needed = rule.selectors.some(selector => {
      const classes = [...selector.matchAll(/\.((?:\\.|[\w-])+)/g)].map(match => match[1].replace(/\\(.)/g, '$1'));
      return classes.every(name => startupClasses.has(name) || /^(seasonal-|christmas-)/.test(name));
    });
    if (!needed) rule.remove();
  });
  root.walkAtRules(rule => { if (rule.nodes && !rule.nodes.length) rule.remove(); });
  return root.toString();
}

export function inlineStorefrontCriticalCss() {
  return {
    name: 'storefront-critical-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.html')) continue;
        let critical = '';
        asset.source = String(asset.source).replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, tag => {
          const href = tag.match(/\bhref="([^"]+)"/)?.[1];
          const stylesheet = href && bundle[href.replace(/^\//, '')];
          if (stylesheet?.type !== 'asset' || !stylesheet.fileName.endsWith('.css')) return tag;
          critical += criticalStorefrontCss(String(stylesheet.source));
          return `${tag.replace('rel="stylesheet"', 'rel="preload" as="style" data-storefront-style')}<noscript>${tag}</noscript>`;
        });
        if (critical) asset.source = asset.source.replace('</head>', `<style data-storefront-critical>${critical}</style></head>`);
      }
    },
  };
}
