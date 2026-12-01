import { annotatePage } from './translation-segments.mjs';

// The development endpoint and middleware share the latest rendered manifest per page.
const manifests = new Map();

export async function onRequest({ url }, next) {
  const response = await next();
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return response;

  const { html, manifest } = annotatePage(await response.text(), url.pathname);
  if (manifest) manifests.set(url.pathname, manifest);
  else manifests.delete(url.pathname);
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}

export function GET({ params }) {
  const revision = params.revision;
  if (/^[a-f0-9]{64}$/.test(revision)) {
    for (const manifest of manifests.values()) {
      if (manifest.revision === revision) return Response.json(manifest);
    }
  }
  return new Response(null, { status: 404 });
}
