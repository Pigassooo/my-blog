import { createHash } from 'node:crypto';
import { parse } from 'parse5';

const excludedTags = new Set([
  'code', 'kbd', 'math', 'noscript', 'option', 'pre', 'samp', 'script', 'style',
  'svg', 'template', 'textarea', 'title',
]);

function translatable(text) {
  if (!/\p{Script=Han}/u.test(text)) return false;
  if (/^(?:(?:[a-z][\w+.-]*:)?\/\/|mailto:|tel:|data:|www\.|\.{0,2}\/)\S+$/i.test(text)) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return false;
  return !/^[^\s?#]+\.(?:png|apng|jpe?g|svg|webp|avif|gif|ico)(?:[?#]\S*)?$/i.test(text);
}

function escapeText(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Annotate only explicitly public, author-supplied content in rendered HTML. */
export function annotatePage(source, page) {
  const document = parse(source, { sourceCodeLocationInfo: true });
  const root = document.childNodes.find((node) => node.tagName === 'html');
  if (!root?.sourceCodeLocation?.startTag) return { html: source };

  const edits = [];
  const segments = [];
  const indexes = new Map();
  function indexFor(text) {
    if (!indexes.has(text)) {
      indexes.set(text, segments.length);
      segments.push(text);
    }
    return indexes.get(text);
  }

  function addAttributes(node, value) {
    const end = node.sourceCodeLocation.startTag.endOffset;
    const position = source[end - 2] === '/' ? end - 2 : end - 1;
    edits.push({ start: position, end: position, value });
  }

  function visit(node, active) {
    if (node.nodeName === '#text') {
      if (!active || !node.sourceCodeLocation) return;
      const { value } = node;
      const text = value.trim();
      if (!translatable(text)) return;
      const left = value.length - value.trimStart().length;
      const right = left + text.length;
      const { startOffset, endOffset } = node.sourceCodeLocation;
      const wrapped = '<span data-segment="' + indexFor(text) + '">' + escapeText(text) + '</span>';
      edits.push({ start: startOffset, end: endOffset, value: value.slice(0, left) + wrapped + value.slice(right) });
      return;
    }
    if (!node.tagName || excludedTags.has(node.tagName)) return;
    const attributes = new Map(node.attrs.map(({ name, value }) => [name, value]));
    if (
      attributes.has('data-en') ||
      attributes.get('translate')?.toLowerCase() === 'no' ||
      /^en(?:-|$)/i.test(attributes.get('lang') ?? '')
    ) return;
    const marked = active || attributes.has('data-translate');
    if (marked && node.sourceCodeLocation?.startTag) {
      let annotations = '';
      for (const name of ['alt', 'title']) {
        const text = attributes.get(name)?.trim();
        if (text && translatable(text) && !attributes.has('data-en-' + name)) {
          annotations += ' data-segment-' + name + '="' + indexFor(text) + '"';
        }
      }
      if (annotations) addAttributes(node, annotations);
    }
    for (const child of node.childNodes) visit(child, marked);
  }
  visit(root, false);

  const revision = segments.length
    ? createHash('sha256').update(JSON.stringify([page, segments]), 'utf8').digest('hex')
    : undefined;
  let rootAttributes = ' data-translation-page="' + escapeText(page).replaceAll('"', '&quot;') + '"';
  if (revision) rootAttributes += ' data-translation-revision="' + revision + '"';
  addAttributes(root, rootAttributes);

  // Edit only annotated ranges, keeping Astro scripts, source whitespace and code intact.
  edits.sort((a, b) => a.start - b.start);
  const chunks = [];
  let cursor = 0;
  for (const edit of edits) {
    chunks.push(source.slice(cursor, edit.start), edit.value);
    cursor = edit.end;
  }
  chunks.push(source.slice(cursor));
  return { html: chunks.join(''), manifest: revision ? { page, revision, segments } : undefined };
}
