import { authorName, englishName } from '../src/data/author-name.mjs';

const encoder = new TextEncoder();
const maxBatchBytes = 112 * 1024; // Leave room for headers under DeepL's 128 KiB request limit.
const maxBatchTexts = 50;
const languagePair = { source_lang: 'ZH', target_lang: 'EN-US' };
const pending = new Map();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function siteBase(value) {
  const site = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(site.hostname);
  if (
    (site.protocol !== 'https:' && !(local && site.protocol === 'http:')) ||
    site.username ||
    site.password ||
    site.search ||
    site.hash ||
    !site.pathname.endsWith('/')
  ) {
    throw new HttpError(503, 'Invalid source site configuration.');
  }
  return site;
}

function canonicalPage(page, site) {
  if (
    !page ||
    !page.startsWith(site.pathname) ||
    page.includes('//') ||
    !(page.endsWith('/') || page === site.pathname + '404.html')
  )
    return false;
  try {
    const url = new URL(page, site);
    if (url.origin !== site.origin || url.search || url.hash || url.pathname !== page) return false;
    return page.split('/').every((part) => {
      const decoded = decodeURIComponent(part);
      return decoded !== '.' && decoded !== '..' && !/[/\\\u0000-\u001F\u007F]/u.test(decoded);
    });
  } catch {
    return false;
  }
}

async function fetchJson(url, options, timeout, source = false) {
  // Keep the same deadline until the response body has been consumed.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...options, redirect: 'manual', signal: controller.signal });
    if (!response.ok) {
      if (source && response.status === 404) throw new HttpError(404, 'Unknown page revision.');
      if (!source && response.status === 429) throw new HttpError(429, 'Translation service is busy.');
      if (!source && response.status === 456) throw new HttpError(503, 'Translation quota unavailable.');
      throw new HttpError(502, source ? 'Source site unavailable.' : 'Translation service unavailable.');
    }
    return await response.json();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (controller.signal.aborted) throw new HttpError(504, 'Upstream request timed out.');
    throw new HttpError(502, 'Invalid upstream response.');
  } finally {
    clearTimeout(timer);
  }
}

async function getSource(site, page, revision) {
  // Only the server-configured base and a validated SHA-256 digest enter this fetch.
  const url = new URL('_translations/' + revision + '.json', site);
  const manifest = await fetchJson(url, {}, 8000, true);
  if (manifest?.page !== page || manifest?.revision !== revision) {
    throw new HttpError(404, 'Unknown page revision.');
  }
  if (!Array.isArray(manifest.segments) || !manifest.segments.every((s) => typeof s === 'string')) {
    throw new HttpError(502, 'Malformed source manifest.');
  }
  const data = encoder.encode(JSON.stringify([page, manifest.segments]));
  const hash = await crypto.subtle.digest('SHA-256', data);
  const actual = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (actual !== revision) throw new HttpError(502, 'Source revision mismatch.');
  return manifest.segments;
}

const nameMarkup = '<n>' + englishName + '</n>';
const xmlOptions = { tag_handling: 'xml', ignore_tags: ['n'], non_splitting_tags: ['n'] };
const requestBody = (text, xml = false) =>
  JSON.stringify({ ...languagePair, ...(xml ? xmlOptions : {}), text });
const byteLength = (text) => encoder.encode(text).length;
const jsonStringBytes = (text) => byteLength(JSON.stringify(text));
const plainOverhead = byteLength(requestBody([]));
const xmlOverhead = byteLength(requestBody([], true));

function prepareText(text, allowXml) {
  const plainBytes = jsonStringBytes(text);
  if (!allowXml) return { text, plainBytes, names: 0, xmlBytes: 0 };
  // Escape original text first. Even literal strings like "<n>" and "&lt;"
  // remain distinguishable from markup generated here.
  const parts = text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .split(authorName);
  const xml = '<p>' + parts.join(nameMarkup) + '</p>';
  return { text, plainBytes, xml, xmlBytes: jsonStringBytes(xml), names: parts.length - 1 };
}

function restoreNames(xml, expectedNames) {
  const root = /^\s*(?:<\?xml\s[^?]*\?>\s*)?<p>([\s\S]*)<\/p>\s*$/u.exec(xml);
  if (!root) throw new HttpError(502, 'Invalid translated paragraph.');
  let restored = 0;
  const text = root[1].replace(/<n>[^<>]*<\/n>/gu, () => {
    restored++;
    return englishName;
  });
  if (restored !== expectedNames || text.includes('<')) {
    throw new HttpError(502, 'Invalid translated name markers.');
  }
  // Decode one layer after removing our own elements, preserving literal markup.
  const entities = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' };
  return text.replace(/&(amp|lt|gt|apos|quot|#x[\da-fA-F]+|#\d+);/gu, (_, entity) => {
    if (Object.hasOwn(entities, entity)) return entities[entity];
    const value = entity.startsWith('#x')
      ? Number.parseInt(entity.slice(2), 16)
      : Number(entity.slice(1));
    if (value > 0x10ffff) throw new HttpError(502, 'Invalid XML character reference.');
    return String.fromCodePoint(value);
  });
}

// Keep a paragraph intact whenever its own request encoding fits. Exceptionally long
// text splits at sentence boundaries or on code points without dividing the name.
function* splitOversized(text, allowXml) {
  const whole = prepareText(text, allowXml);
  if ((whole.names ? whole.xmlBytes + xmlOverhead : whole.plainBytes + plainOverhead) <= maxBatchBytes) {
    yield whole;
    return;
  }
  const points = Array.from(text);
  // A protected two-character name expands to 18 ASCII bytes. All other
  // code points occupy at most six JSON/XML bytes after escaping.
  const step = whole.names ? 8000 : 16000;
  for (let start = 0; start < points.length;) {
    let end = Math.min(start + step, points.length);
    if (end < points.length) {
      const halfway = start + Math.floor(step / 2);
      for (let i = end - 1; i >= halfway; i--) {
        if (/[。！？.!?；;\s]/u.test(points[i])) {
          end = i + 1;
          break;
        }
      }
      if (points[end - 1] === authorName[0] && points[end] === authorName[1]) end--;
    }
    yield prepareText(points.slice(start, end).join(''), allowXml);
    start = end;
  }
}

function* batches(segments) {
  const allowXml = segments.some((segment) => segment.includes(authorName));
  let items = [];
  let xml = false;
  let plainBytes = plainOverhead;
  let xmlBytes = xmlOverhead;
  for (const [index, segment] of segments.entries()) {
    if (!segment.trim()) continue;
    for (const part of splitOversized(segment, allowXml)) {
      const comma = items.length ? 1 : 0;
      const bytes =
        (xml || part.names ? xmlBytes + part.xmlBytes : plainBytes + part.plainBytes) + comma;
      if (items.length && (items.length === maxBatchTexts || bytes > maxBatchBytes)) {
        yield { items, xml };
        items = [];
        xml = false;
        plainBytes = plainOverhead;
        xmlBytes = xmlOverhead;
      }
      plainBytes += (items.length ? 1 : 0) + part.plainBytes;
      xmlBytes += (items.length ? 1 : 0) + part.xmlBytes;
      xml ||= part.names > 0;
      items.push({ ...part, index });
    }
  }
  if (items.length) yield { items, xml };
}

async function translate(segments, key) {
  const results = segments.map(() => []);
  for (const { items, xml } of batches(segments)) {
    if (!key) throw new HttpError(503, 'Translation service is not configured.');
    const host = key.endsWith(':fx') ? 'api-free.deepl.com' : 'api.deepl.com';
    const result = await fetchJson(
      'https://' + host + '/v2/translate',
      {
        method: 'POST',
        headers: { Authorization: 'DeepL-Auth-Key ' + key, 'Content-Type': 'application/json' },
        body: requestBody(
          items.map((item) => (xml ? item.xml : item.text)),
          xml,
        ),
      },
      20000,
    );
    if (
      !Array.isArray(result?.translations) ||
      result.translations.length !== items.length ||
      !result.translations.every((item) => typeof item?.text === 'string' && item.text.trim())
    ) {
      throw new HttpError(502, 'Malformed translation response.');
    }
    items.forEach(({ index, names }, i) => {
      const value = result.translations[i].text;
      results[index].push(xml ? restoreNames(value, names) : value);
    });
  }
  return results.map((parts, i) => (parts.length ? parts.join(' ') : segments[i]));
}

async function getTranslation(site, page, revision, env) {
  const cacheKey = 'v2:zh:en-us:' + revision;
  const cached = await env.TRANSLATIONS.get(cacheKey, 'json');
  if (
    cached?.revision === revision &&
    Array.isArray(cached.translations) &&
    cached.translations.every((item) => typeof item === 'string')
  ) {
    if (cached.page !== page) throw new HttpError(404, 'Unknown page revision.');
    return { revision, translations: cached.translations };
  }
  const segments = await getSource(site, page, revision);
  const translations = await translate(segments, env.DEEPL_AUTH_KEY);
  await env.TRANSLATIONS.put(cacheKey, JSON.stringify({ page, revision, translations }));
  return { revision, translations };
}

function shareInFlight(key, start) {
  const active = pending.get(key);
  if (active) return active;
  // Share only parsed data. Each caller constructs and owns its own Response.
  const promise = start().finally(() => pending.delete(key));
  pending.set(key, promise);
  return promise;
}

export default {
  async fetch(request, env) {
    const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' });
    try {
      const site = siteBase(env.SITE_URL);
      const origin = request.headers.get('Origin');
      if (origin && origin !== site.origin) throw new HttpError(403, 'Origin is not allowed.');
      if (origin) headers.set('Access-Control-Allow-Origin', origin);
      const url = new URL(request.url);
      if (url.pathname !== '/translate') throw new HttpError(404, 'Unknown endpoint.');
      if (request.method === 'OPTIONS') {
        headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
        return new Response(null, { status: 204, headers });
      }
      if (request.method !== 'GET') {
        headers.set('Allow', 'GET, OPTIONS');
        throw new HttpError(405, 'Use GET.');
      }
      const page = url.searchParams.get('page');
      const revision = url.searchParams.get('revision');
      if (
        url.searchParams.size !== 2 ||
        !canonicalPage(page, site) ||
        !/^[0-9a-f]{64}$/.test(revision ?? '')
      ) {
        throw new HttpError(400, 'Expected a canonical page and SHA-256 revision.');
      }
      const taskKey = JSON.stringify([site.href, page, revision]);
      const value = await shareInFlight(taskKey, () => getTranslation(site, page, revision, env));
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return Response.json(value, { headers });
    } catch (error) {
      const known = error instanceof HttpError;
      return Response.json(
        { error: known ? error.message : 'Translation is unavailable.' },
        {
          status: known ? error.status : 503,
          headers,
        },
      );
    }
  },
};
