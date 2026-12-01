import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { annotatePage } from './translation-segments.mjs';

const page = '/my-blog/writing/sample/';
const render = (body, path = page) => annotatePage('<!doctype html><html><body>' + body + '</body></html>', path);

test('maps inline Markdown and image attributes to a deterministic manifest', () => {
  const input = '<p data-translate> 阅读 <a href="/文章" title="来源">原文</a> &amp; <b>原文</b>。' +
    '<img src="pic.png" alt="示意图" title="来源"></p>';
  const { html, manifest } = render(input);
  const segments = ['阅读', '来源', '原文', '示意图'];
  const revision = createHash('sha256').update(JSON.stringify([page, segments])).digest('hex');
  assert.deepEqual(manifest, { page, revision, segments });
  assert.ok(html.includes(' <span data-segment="0">阅读</span> '));
  assert.ok(html.includes('<a href="/文章" title="来源" data-segment-title="1"><span data-segment="2">原文</span></a>'));
  assert.ok(html.includes(' &amp; <b><span data-segment="2">原文</span></b>。'));
  assert.ok(html.includes('src="pic.png" alt="示意图" title="来源" data-segment-alt="3" data-segment-title="1"'));
  assert.ok(html.includes('data-translation-revision="' + revision + '"'));
  assert.notEqual(render(input.replace('示意图', '新图')).manifest.revision, revision);
  assert.notEqual(render(input, '/my-blog/elsewhere/').manifest.revision, revision);
});

test('publishes only marked author content, with no manifest for an empty page', () => {
  const body = '<p>未公开标记的内容</p><div data-translate>' +
    '<code>代码</code><pre>保留空格</pre><script>const value = "&lt;"</script>' +
    '<style>.x { color: red; }</style><svg><text>图标</text></svg><span lang="en-US">English</span>' +
    '<span translate="no"><b>无需翻译</b></span><span data-en="Open">打开</span>' +
    '<a href="https://example.com">https://example.com</a><i>images/foo.png</i><i>hi@example.com</i>' +
    '<strong>TypeScript</strong><i>English text already.</i></div>';
  const { html, manifest } = render(body);
  assert.equal(manifest, undefined);
  assert.ok(html.includes(body));
  assert.ok(html.includes('data-translation-page="' + page + '"'));
  assert.ok(!html.includes('data-translation-revision'));
});
