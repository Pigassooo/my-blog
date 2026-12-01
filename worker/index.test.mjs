import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import worker from './index.mjs';

const siteUrl = 'https://pigassooo.github.io/my-blog/';
const siteOrigin = new URL(siteUrl).origin;
const defaultPage = '/my-blog/writing/%E9%98%85%E8%AF%BB/';
const english = (text) => 'en(' + text + ')';

function content(segments = ['你好', '作品'], page = defaultPage) {
  const revision = createHash('sha256')
    .update(JSON.stringify([page, segments]))
    .digest('hex');
  return { page, revision, segments };
}

function setup(t, manifest = content(), options = {}) {
  const values = new Map();
  const sources = [];
  const requests = [];
  const env = {
    SITE_URL: options.site || siteUrl,
    DEEPL_AUTH_KEY: options.key ?? 'example:fx',
    TRANSLATIONS: {
      get: async (key) => (values.has(key) ? JSON.parse(values.get(key)) : null),
      put: async (key, value) => {
        values.set(key, value);
      },
    },
  };
  const translator =
    options.translator ||
    ((body) => Response.json({ translations: body.text.map((text) => ({ text: english(text) })) }));
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const href = String(url);
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal instanceof AbortSignal);
    if (href.startsWith(env.SITE_URL)) {
      sources.push(href);
      if (options.source) return options.source();
      return Response.json(manifest);
    }
    assert.ok(
      href === 'https://api-free.deepl.com/v2/translate' ||
        href === 'https://api.deepl.com/v2/translate',
    );
    const body = JSON.parse(init.body);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'DeepL-Auth-Key ' + env.DEEPL_AUTH_KEY);
    assert.equal(body.source_lang, 'ZH');
    assert.equal(body.target_lang, 'EN-US');
    requests.push({ href, body, bytes: Buffer.byteLength(init.body) });
    return translator(body, init);
  });
  async function request({
    page = manifest.page,
    revision = manifest.revision,
    origin = new URL(env.SITE_URL).origin,
    method = 'GET',
    path = '/translate',
    extra = [],
  } = {}) {
    const url = new URL(path, 'https://worker.example');
    url.searchParams.set('page', page);
    url.searchParams.set('revision', revision);
    for (const [key, value] of extra) url.searchParams.append(key, value);
    return worker.fetch(new Request(url, { method, headers: origin ? { Origin: origin } : {} }), env);
  }
  return { env, values, sources, requests, request };
}

test('authenticates, verifies the published revision and serves an unchanged page from KV', async (t) => {
  const manifest = content(['标题', '', '  ', '正文']);
  const app = setup(t, manifest);
  const result = await app.request();
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('access-control-allow-origin'), siteOrigin);
  assert.match(result.headers.get('cache-control'), /immutable/);
  assert.deepEqual(await result.json(), {
    revision: manifest.revision,
    translations: ['en(标题)', '', '  ', 'en(正文)'],
  });
  assert.deepEqual(app.sources, [siteUrl + '_translations/' + manifest.revision + '.json']);
  assert.equal(app.requests[0].href, 'https://api-free.deepl.com/v2/translate');
  assert.equal(app.values.size, 1);
  delete app.env.DEEPL_AUTH_KEY;
  assert.equal((await app.request()).status, 200);
  assert.equal((await app.request({ page: '/my-blog/about/' })).status, 404);
  assert.equal(app.requests.length, 1);
  assert.equal(app.sources.length, 1);
});

test('Pro endpoint, 50-item batches and stable order across batches', async (t) => {
  const segments = Array.from({ length: 103 }, (_, i) => '段落' + i);
  const app = setup(t, content(segments), { key: 'sample-pro' });
  const response = await app.request();
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).translations, segments.map(english));
  assert.deepEqual(
    app.requests.map(({ body }) => body.text.length),
    [50, 50, 3],
  );
  assert.ok(app.requests.every(({ href }) => href === 'https://api.deepl.com/v2/translate'));
});

test('UTF-8 batching and oversized text reassembly preserve positions and code points', async (t) => {
  const segments = ['首段', '🌙'.repeat(38000) + '。' + '引号"'.repeat(21000), '尾段'];
  const app = setup(t, content(segments), {
    translator: (body) => Response.json({ translations: body.text.map((text) => ({ text })) }),
  });
  const response = await app.request();
  assert.equal(response.status, 200);
  const result = (await response.json()).translations;
  assert.equal(result.length, segments.length);
  assert.equal(result[1].replaceAll(' ', ''), segments[1]);
  assert.equal(result[0], segments[0]);
  assert.equal(result[2], segments[2]);
  assert.ok(app.requests.length > 1);
  assert.ok(app.requests.every(({ body, bytes }) => body.text.length <= 50 && bytes <= 112 * 1024));
});

test('rejects disallowed origins, methods, arbitrary input and non-canonical paths before I/O', async (t) => {
  const app = setup(t);
  for (const page of [
    'https://example.org/notes/',
    '/other/',
    '/my-blog/../',
    '/my-blog/%2e/',
    '/my-blog/%2f/',
    '/my-blog/path?x=1',
    '/my-blog/foo//bar/',
    '/my-blog/bad%/',
  ]) {
    assert.equal((await app.request({ page })).status, 400);
  }
  for (const extra of [[['text', 'anything']], [['page', defaultPage]]]) {
    assert.equal((await app.request({ extra })).status, 400);
  }
  assert.equal((await app.request({ revision: '1'.repeat(63) })).status, 400);
  const external = await app.request({ origin: 'https://elsewhere.example' });
  assert.equal(external.status, 403);
  assert.equal(external.headers.get('access-control-allow-origin'), null);
  assert.equal((await app.request({ method: 'POST' })).status, 405);
  assert.equal((await app.request({ path: '/' })).status, 404);
  assert.equal((await app.request({ method: 'OPTIONS' })).status, 204);
  assert.equal(app.sources.length + app.requests.length + app.values.size, 0);
});

test('checks both the manifest page and cryptographic digest before translating', async (t) => {
  const manifest = content();
  const app = setup(t, manifest);
  assert.equal((await app.request({ page: '/my-blog/about/' })).status, 404);
  assert.equal((await app.request({ revision: 'a'.repeat(64) })).status, 404);
  manifest.segments[0] = '已修改';
  assert.equal((await app.request()).status, 502);
  assert.equal(app.requests.length + app.values.size, 0);
});

test('missing or malformed site manifests never reach DeepL', async (t) => {
  let answer = new Response(null, { status: 404 });
  const app = setup(t, content(), { source: () => answer });
  assert.equal((await app.request()).status, 404);
  answer = new Response(null, { status: 302, headers: { Location: 'https://example.org/' } });
  assert.equal((await app.request()).status, 502);
  answer = new Response('<html>missing</html>');
  assert.equal((await app.request()).status, 502);
  assert.equal(app.requests.length + app.values.size, 0);
});

test('two simultaneous first requests share one translation and independent response bodies', async (t) => {
  const app = setup(t);
  const [a, b] = await Promise.all([app.request(), app.request()]);
  assert.deepEqual(await a.json(), await b.json());
  assert.equal(app.sources.length, 1);
  assert.equal(app.requests.length, 1);
  assert.equal(app.values.size, 1);
});

test('quota failures and partial translations are not cached; retry can succeed', async (t) => {
  let attempt = 0;
  const app = setup(t, content(), {
    translator(body) {
      attempt += 1;
      if (attempt === 1) return new Response(null, { status: 456 });
      if (attempt === 2) return Response.json({ translations: [{ text: 'Only one' }] });
      return Response.json({ translations: body.text.map((text) => ({ text: english(text) })) });
    },
  });
  for (const code of [503, 502]) {
    const response = await app.request();
    assert.equal(response.status, code);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(app.values.size, 0);
  }
  assert.equal((await app.request()).status, 200);
  assert.equal(app.values.size, 1);
});

test('a missing secret returns a retryable response without an upstream translation call', async (t) => {
  const app = setup(t, content(), { key: '' });
  assert.equal((await app.request()).status, 503);
  assert.equal(app.requests.length + app.values.size, 0);
});

test('relative manifest path works under a local Pages preview', async (t) => {
  const site = 'http://127.0.0.1:4321/my-blog/';
  const manifest = content(['首页'], '/my-blog/');
  const app = setup(t, manifest, { site });
  const response = await app.request();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://127.0.0.1:4321');
  assert.deepEqual(app.sources, [site + '_translations/' + manifest.revision + '.json']);
});

test('timeout aborts translation, returns 504 and leaves no cached result', async (t) => {
  let start;
  const began = new Promise((resolve) => {
    start = resolve;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = setup(t, content(), {
    translator(_body, { signal }) {
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        start();
      });
    },
  });
  const pending = app.request();
  await began;
  t.mock.timers.tick(20001);
  const result = await pending;
  assert.equal(result.status, 504);
  assert.equal(app.values.size, 0);
});

test('protects every author name while translating its sentence and ordinary text in one batch', async (t) => {
  const segments = ['我是张峰，张峰写了这篇文章。', '字符串 <n> & &lt;p&gt; "引号"'];
  const app = setup(t, content(segments), {
    translator(body) {
      assert.equal(body.tag_handling, 'xml');
      assert.deepEqual(body.ignore_tags, ['n']);
      assert.deepEqual(body.non_splitting_tags, ['n']);
      assert.deepEqual(body.text, [
        '<p>我是<n>Orion Zhang</n>，<n>Orion Zhang</n>写了这篇文章。</p>',
        '<p>字符串 &lt;n&gt; &amp; &amp;lt;p&amp;gt; "引号"</p>',
      ]);
      return Response.json({
        translations: [
          { text: '<p>I am <n>Orion Zhang</n>, and <n>Orion Zhang</n> wrote this article.</p>' },
          { text: '<p>The string &lt;n&gt; &amp; &amp;lt;p&amp;gt; &quot;quotes&#x22;</p>' },
        ],
      });
    },
  });
  const result = await app.request();
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).translations, [
    'I am Orion Zhang, and Orion Zhang wrote this article.',
    'The string <n> & &lt;p&gt; "quotes"',
  ]);
  assert.equal(app.requests.length, 1);
});

test('only batches containing the author name use XML; malformed name markers never reach KV', async (t) => {
  const segments = [...Array(50).fill('字面 <n> &'), '张峰与张峰'];
  const app = setup(t, content(segments), {
    translator(body) {
      if (body.tag_handling)
        return Response.json({ translations: [{ text: '<p><n>Orion Zhang</n></p>' }] });
      return Response.json({ translations: body.text.map((text) => ({ text })) });
    },
  });
  assert.equal((await app.request()).status, 502);
  assert.equal(app.values.size, 0);
  assert.equal(app.requests.length, 2);
  assert.equal(app.requests[0].body.tag_handling, undefined);
  assert.equal(app.requests[0].body.text[0], '字面 <n> &');
});

test('measures escaped mixed batches in UTF-8 and never splits a name or XML entity', async (t) => {
  const name = '张峰',
    englishName = 'Orion Zhang';
  const segments = [
    '<&'.repeat(22000),
    '甲'.repeat(7999) + name + '🌙<>&'.repeat(12000) + name.repeat(13000),
    '末段',
  ];
  const app = setup(t, content(segments), {
    translator: (body) => Response.json({ translations: body.text.map((text) => ({ text })) }),
  });
  const response = await app.request();
  assert.equal(response.status, 200);
  const result = (await response.json()).translations;
  assert.equal(result[0], segments[0]);
  assert.equal(
    result[1].replaceAll(' ', ''),
    segments[1].replaceAll(name, englishName.replaceAll(' ', '')),
  );
  assert.equal(result[2], segments[2]);
  assert.ok(app.requests.length > 1);
  assert.ok(app.requests.every(({ bytes, body }) => bytes <= 112 * 1024 && body.text.length <= 50));
});
