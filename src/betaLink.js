// The menu's Beta / Exit Beta link: production (site root) and the test site (/test/) point at each
// other's copy of the current page. Links are relative, so they work under any Pages base path.
export function betaLink({ pathname, search = '', hash = '' }) {
  const onTest = /\/test\/[^/]*$/.test(pathname);
  const file = pathname.split('/').pop();
  const page = file === 'index.html' ? '' : file;
  return {
    label: onTest ? 'Exit Beta' : 'Beta',
    href: `${onTest ? '../' : 'test/'}${page}${search}${hash}` || './',
  };
}
