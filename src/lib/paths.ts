/** Resolve a site-local link against the GitHub Pages project directory. */
export function sitePath(path = ''): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return base + '/' + path.replace(/^\/+/, '');
}
