type Language = 'zh' | 'en';
type Target = { element: Element; attribute: string | null; original: string };
type FixedText = Target & { english: string };
type Segment = Target & { index: number };

function capture(element: Element, attribute: string | null): Target {
  const original = attribute === null ? element.textContent : element.getAttribute(attribute);
  return { element, attribute, original: original ?? '' };
}

function write(target: Target, value: string) {
  if (target.attribute === null) target.element.textContent = value;
  else target.element.setAttribute(target.attribute, value);
}

function collectFixedText() {
  const fixed: FixedText[] = [];
  for (const attribute of [null, 'aria-label', 'title', 'content', 'alt']) {
    const marker = attribute ? 'data-en-' + attribute : 'data-en';
    for (const element of document.querySelectorAll('[' + marker + ']')) {
      fixed.push({ ...capture(element, attribute), english: element.getAttribute(marker)! });
    }
  }
  const dates = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });
  for (const element of document.querySelectorAll<HTMLTimeElement>('time[data-local-date][datetime]')) {
    const date = new Date(element.dateTime);
    if (!isNaN(date.getTime())) fixed.push({ ...capture(element, null), english: dates.format(date) });
  }
  return fixed;
}

function collectSegments() {
  const segments: Segment[] = [];
  for (const [marker, attribute] of [
    ['data-segment', null], ['data-segment-alt', 'alt'], ['data-segment-title', 'title'],
    ['data-segment-text', null], ['data-segment-content', 'content'],
  ] as const) {
    for (const element of document.querySelectorAll('[' + marker + ']')) {
      segments.push({ ...capture(element, attribute), index: Number(element.getAttribute(marker)) });
    }
  }
  return segments;
}

function storageGet(storage: 'localStorage' | 'sessionStorage', key: string) {
  try { return window[storage].getItem(key); } catch { return null; }
}

function storageSet(storage: 'localStorage' | 'sessionStorage', key: string, value: string) {
  try { window[storage].setItem(key, value); } catch { /* Navigation also carries the language. */ }
}

// Chinese prose can place links and inline code directly against the surrounding words.
function spaceEnglishProse() {
  const inserted: Text[] = [];
  const blocks = 'p, li, dt, dd, td, th, h1, h2, h3, h4, h5, h6, figcaption, blockquote, div';
  for (const prose of document.querySelectorAll('.prose[data-translate]')) {
    const walker = document.createTreeWalker(prose, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node instanceof Element) {
          if (node.matches('script, style, pre, svg, math, [hidden]')) return NodeFilter.FILTER_REJECT;
          return node.matches('br, hr, img') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let previous: Text | null = null;
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (!(node instanceof Text)) { previous = null; continue; }
      if (previous && previous.parentElement?.closest(blocks) === node.parentElement?.closest(blocks)
        && /[\p{L}\p{N}),;:!?\.\]]$/u.test(previous.data) && /^[\p{L}\p{N}(]/u.test(node.data)) {
        const before = previous.parentElement?.closest('[data-segment]');
        const after = node.parentElement?.closest('[data-segment]');
        if (before || after) {
          const space = document.createTextNode(' ');
          if (after) after.before(space);
          else before!.after(space);
          inserted.push(space);
        }
      }
      previous = node;
    }
  }
  return inserted;
}

export function initLanguageSwitch() {
  const button = document.querySelector<HTMLButtonElement>('#site-language')!;
  const notice = document.querySelector<HTMLElement>('#translation-note')!;
  const status = notice.querySelector<HTMLElement>('[role="status"]')!;
  const retry = notice.querySelector('button')!;
  const root = document.documentElement;
  const preferenceKey = import.meta.env.BASE_URL + ':language';
  const page = root.dataset.translationPage;
  const revision = root.dataset.translationRevision;
  const cacheKey = preferenceKey + ':en:v2:' + revision;
  const fixed = collectFixedText();
  const segments = collectSegments();
  const sourceBlocks = Array.from(document.querySelectorAll('[data-translate]'))
    .filter(element => element.matches('[data-segment-alt], [data-segment-title]')
      || element.querySelector('[data-segment], [data-segment-alt], [data-segment-title]'))
    .map(element => ({ element, originalLanguage: element.getAttribute('lang') }));
  const count = segments.reduce((n, segment) => Math.max(n, segment.index + 1), 0);
  const title = document.querySelector('title[data-mirror-title]');
  const description = document.querySelector('meta[data-mirror-description]');
  const originalTitle = document.title;
  const originalDescription = description?.getAttribute('content') ?? '';
  const endpoint = button.dataset.endpoint;
  let language: Language;
  let request: AbortController | undefined;
  let insertedSpaces: Text[] = [];

  function preferred(): Language {
    const query = new URL(location.href).searchParams.get('lang');
    if (query === 'en' || query === 'zh') return query;
    return storageGet('localStorage', preferenceKey) === 'en' ? 'en' : 'zh';
  }

  function message(text = '', canRetry = false) {
    status.textContent = text;
    retry.hidden = !canRetry;
    notice.hidden = !text;
  }

  function syncMetadata() {
    if (title) {
      const heading = document.querySelector('[data-page-title]')?.textContent;
      document.title = language === 'en' && heading
        ? heading + ' · ' + title.getAttribute('data-mirror-title') : originalTitle;
    }
    if (description) {
      description.setAttribute('content', language === 'en'
        ? document.querySelector('[data-page-summary]')?.textContent ?? originalDescription
        : originalDescription);
    }
  }

  function valid(value: unknown): value is string[] {
    return Array.isArray(value) && value.length === count
      && value.every(text => typeof text === 'string' && text.trim().length > 0);
  }

  function showTranslation(texts: string[]) {
    for (const segment of segments) write(segment, texts[segment.index]);
    insertedSpaces = spaceEnglishProse();
    for (const { element } of sourceBlocks) element.setAttribute('lang', 'en');
    syncMetadata();
    message('Machine-translated from Chinese.');
  }

  async function translate() {
    if (!count) return;
    const saved = storageGet('sessionStorage', cacheKey);
    if (saved) {
      try {
        const texts: unknown = JSON.parse(saved);
        if (valid(texts)) { showTranslation(texts); return; }
      } catch { /* A fresh response replaces an unreadable cache entry. */ }
    }
    if (!endpoint || !revision || !page) {
      message('English translation is unavailable. Showing the Chinese original.');
      return;
    }
    message('Translating from Chinese…');
    const controller = new AbortController();
    request = controller;
    const timeout = window.setTimeout(() => controller.abort(), 75000);
    try {
      const url = new URL(endpoint);
      url.searchParams.set('page', page);
      url.searchParams.set('revision', revision);
      const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
      if (!response.ok) throw new Error('Translation unavailable');
      const data = await response.json();
      if (data.revision !== revision || !valid(data.translations)) throw new Error('Invalid translation');
      if (request !== controller || language !== 'en') return;
      storageSet('sessionStorage', cacheKey, JSON.stringify(data.translations));
      showTranslation(data.translations);
    } catch {
      if (request === controller && language === 'en') {
        message('Translation could not be loaded. Showing the Chinese original.', true);
      }
    } finally {
      clearTimeout(timeout);
      if (request === controller) request = undefined;
    }
  }

  // Regular links still work if the browser disables preference storage.
  const internalLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(link => {
    const href = link.getAttribute('href')!;
    return !href.startsWith('#') && !link.hasAttribute('download') && link.origin === location.origin
      && !new URL(link.href).searchParams.has('lang')
      && link.pathname.startsWith(import.meta.env.BASE_URL.replace(/\/$/, '') + '/') && link.pathname.endsWith('/');
  }).map(link => ({ link, href: link.getAttribute('href')! }));

  function apply(next: Language) {
    request?.abort();
    request = undefined;
    language = next;
    storageSet('localStorage', preferenceKey, next);
    root.lang = next === 'en' ? 'en' : 'zh-CN';
    for (const space of insertedSpaces) space.remove();
    insertedSpaces = [];
    for (const item of fixed) write(item, next === 'en' ? item.english : item.original);
    for (const segment of segments) write(segment, segment.original);
    for (const { element, originalLanguage } of sourceBlocks) {
      if (next === 'en' || originalLanguage) element.setAttribute('lang', originalLanguage ?? 'zh-CN');
      else element.removeAttribute('lang');
    }
    for (const { link, href } of internalLinks) {
      if (next === 'zh') { link.setAttribute('href', href); continue; }
      const url = new URL(href, location.href);
      url.searchParams.set('lang', 'en');
      link.setAttribute('href', url.pathname + url.search + url.hash);
    }
    button.textContent = next === 'en' ? '中文' : 'English';
    button.lang = next === 'en' ? 'zh-CN' : 'en';
    button.setAttribute('aria-label', next === 'en' ? '切换至中文' : 'Read in English');
    document.dispatchEvent(new CustomEvent('site:language', { detail: next }));
    message();
    syncMetadata();
    if (next === 'en') void translate();
  }

  button.addEventListener('click', () => {
    const next = language === 'en' ? 'zh' : 'en';
    const url = new URL(location.href);
    url.searchParams.set('lang', next);
    history.replaceState(history.state, '', url);
    apply(next);
  });
  retry.addEventListener('click', () => { if (!request && language === 'en') void translate(); });
  window.addEventListener('pageshow', event => {
    if (event.persisted && preferred() !== language) apply(preferred());
  });
  window.addEventListener('popstate', () => { if (preferred() !== language) apply(preferred()); });
  apply(preferred());
  button.hidden = false;
}
