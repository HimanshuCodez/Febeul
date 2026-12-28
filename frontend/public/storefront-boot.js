// Run before the body is parsed so the public HTML does not flash before React.
// Without JavaScript the normal, readable public document remains visible.
(() => {
  for (const link of document.querySelectorAll('link[data-storefront-style]')) {
    const apply = () => {
      if (link.rel !== 'preload') return;
      link.rel = 'stylesheet';
      link.removeAttribute('as');
    };
    link.addEventListener('load', apply);
    if (performance.getEntriesByName(link.href).some(resource => resource.responseEnd > 0)) apply();
  }
  if (document.documentElement.classList.contains('storefront-ready')) return;
  document.documentElement.classList.add('storefront-booting');
  let deadline;
  const finish = () => {
    clearTimeout(deadline);
    document.documentElement.classList.remove('storefront-booting');
    document.getElementById('storefront-boot-loader')?.remove();
    window.removeEventListener('febeul:mounted', finish);
    window.removeEventListener('error', onScriptError, true);
  };
  const onScriptError = event => {
    if (event.target instanceof HTMLScriptElement && event.target.type === 'module') finish();
  };
  window.addEventListener('febeul:mounted', finish, { once: true });
  window.addEventListener('error', onScriptError, true);
  // Recover the useful HTML if the application bundle cannot start.
  deadline = setTimeout(finish, 20000);
})();
